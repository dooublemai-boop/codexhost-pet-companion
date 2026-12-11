import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { Readable } from "node:stream";
import { connect } from "node:tls";

function proxyAddress(value, allowCredentials = false) {
  const url = typeof value === "string" && value.length <= 2048 && URL.parse(value.trim());
  if (
    !url || !["http:", "https:"].includes(url.protocol) || url.pathname !== "/" ||
    url.href.includes("?") || url.href.includes("#") ||
    (!allowCredentials && (url.username || url.password))
  ) throw new Error("Enter an HTTP or HTTPS proxy address, such as http://127.0.0.1:7890");
  return url;
}

export function normalizeMarketProxy(value) {
  if (typeof value !== "string") throw new Error("Invalid market proxy address");
  const address = value.trim();
  if (!address) return "";
  const hostPort = /^(?:[a-z0-9._-]+|\[[\da-f:.]+\]):\d+$/iu;
  return proxyAddress(hostPort.test(address) ? `http://${address}` : address).origin;
}

export function marketProxy(target, configured, env = process.env) {
  if (configured) return proxyAddress(configured);
  const setting = (name) => env[name.toLowerCase()]?.trim() || env[name]?.trim();
  const value = setting("HTTPS_PROXY") || setting("ALL_PROXY") || setting("HTTP_PROXY");
  if (!value) return null;
  const host = new URL(target).hostname;
  const bypass = (setting("NO_PROXY") ?? "").toLowerCase().split(/[,\s]+/u).some((entry) => {
    if (entry === "*") return true;
    const [name, port] = entry.split(":");
    if (!name || (port && port !== "443")) return false;
    if (name.startsWith("*.")) return host.endsWith(name.slice(1));
    if (name.startsWith(".")) return host.endsWith(name);
    return host === name;
  });
  return bypass ? null : proxyAddress(value, true);
}

export async function fetchThroughProxy(value, proxy, { headers, signal }) {
  const target = new URL(value);
  const authority = `${target.hostname}:443`;
  const proxyHeaders = { host: authority };
  if (proxy.username || proxy.password) {
    const credentials = `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`;
    proxyHeaders["proxy-authorization"] = `Basic ${Buffer.from(credentials).toString("base64")}`;
  }
  const socket = await new Promise((resolve, reject) => {
    const request = proxy.protocol === "https:" ? httpsRequest : httpRequest;
    request(proxy.origin, { method: "CONNECT", path: authority, headers: proxyHeaders, signal, agent: false })
      .once("connect", (response, tunnel, head) => {
        if (response.statusCode !== 200 || head.length) {
          tunnel.destroy();
          reject(new Error(`Market proxy could not open a tunnel (HTTP ${response.statusCode})`));
          return;
        }
        resolve(tunnel);
      })
      .once("error", (error) => reject(new Error(`Could not connect to the market proxy (${error.code ?? "connection failed"})`)))
      .end();
  });
  return new Promise((resolve, reject) => {
    httpsRequest(target, {
      headers: { ...headers, "accept-encoding": "identity" },
      signal,
      createConnection: () => connect({ socket, servername: target.hostname }),
    }, (response) => {
      resolve({
        status: response.statusCode,
        ok: response.statusCode >= 200 && response.statusCode < 300,
        headers: { get: (name) => response.headers[name] },
        body: Readable.toWeb(response, { strategy: { size: (chunk) => chunk.byteLength } }),
      });
    })
      .once("error", (error) => {
        socket.destroy();
        reject(new Error(`Market connection through the proxy failed (${error.code ?? "connection failed"})`));
      })
      .end();
  });
}
