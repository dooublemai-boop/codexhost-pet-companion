import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { JSDOM } from "jsdom";
import { mount } from "../page/index.mjs";
import { activate } from "../backend/index.mjs";
import { createLibrary } from "../backend/library.mjs";
import { marketProxy, normalizeMarketProxy } from "../backend/proxy.mjs";
import { PET_PACKAGE_LIMIT, PET_UPLOAD_CHUNK } from "../shared/pet-package.mjs";
import { makeZip, pngAtlas } from "./fixtures/archive.mjs";

const cleanup = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  for (const dispose of cleanup.splice(0).reverse()) await dispose();
});

async function backend() {
  const directory = await mkdtemp(path.join(tmpdir(), "pet-import-"));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  let settings = {};
  const handlers = new Map();
  cleanup.push(await activate({
    extensionDir: path.resolve("."),
    dataDir: directory,
    readSettings: async () => settings,
    writeSettings: async (next) => (settings = next),
    activity: { read: async () => ({ running: 0, waiting: 0, sessions: [], notifications: [] }) },
    handle: (name, handler) => handlers.set(name, handler),
  }));
  return { directory, invoke: (method, input) => handlers.get(method)(input) };
}

it("applies the proxy saved in plugin settings even when the backend has no proxy environment", async () => {
  for (const name of ["HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY"]) {
    vi.stubEnv(name, "");
    vi.stubEnv(name.toLowerCase(), "");
  }
  const server = createServer();
  const targets = [];
  let stalledTunnel;
  server.on("connect", (request, socket) => {
    targets.push(request.url);
    socket.on("error", () => undefined);
    if (request.url === "codex-pets.net:443") {
      stalledTunnel = socket;
      return;
    }
    socket.end("HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\n\r\n");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  cleanup.push(() => {
    stalledTunnel?.destroy();
    return new Promise((resolve) => server.close(resolve));
  });
  const { invoke } = await backend();
  const proxy = `http://127.0.0.1:${server.address().port}`;
  await expect(invoke("saveMarketProxy", { address: "socks5://127.0.0.1:1080" })).resolves.toEqual({ error: "invalidProxy" });
  await expect(invoke("saveMarketProxy", { address: `127.0.0.1:${server.address().port}` })).resolves.toEqual({ address: proxy });
  expect(invoke("status").settings.marketProxy).toBe(proxy);
  await expect(invoke("search", { market: "petdex" })).resolves.toMatchObject({ error: expect.stringMatching(/proxy.*407/) });
  const started = Date.now();
  await expect(invoke("search", { market: "codex-pets" })).resolves.toEqual({ error: "Market request timed out" });
  expect(Date.now() - started).toBeLessThan(9_000);
  expect(targets).toEqual(["petdex.dev:443", "codex-pets.net:443"]);
  await expect(invoke("saveMarketProxy", { address: "" })).resolves.toEqual({ address: "" });
  expect(invoke("beginPetImport", { size: 24 })).toMatchObject({ value: expect.any(String) });
}, 15_000);

it("uses HTTPS, ALL and HTTP proxy settings in order and honors the bypass list", () => {
  const target = "https://assets.petdex.dev/pet.png";
  const env = {
    HTTPS_PROXY: "https://proxy.test:9443",
    all_proxy: "http://fallback.test:8888",
    HTTP_PROXY: "http://http.test:8000",
  };
  expect(marketProxy(target, "", env).origin).toBe(env.HTTPS_PROXY);
  expect(marketProxy(target, "", { ...env, HTTPS_PROXY: "" }).origin).toBe(env.all_proxy);
  expect(marketProxy(target, "", { HTTP_PROXY: env.HTTP_PROXY }).origin).toBe(env.HTTP_PROXY);
  expect(marketProxy(target, "", { ...env, NO_PROXY: ".petdex.dev:443" })).toBeNull();
  expect(marketProxy(target, "http://localhost:7890", { ...env, NO_PROXY: "*" }).port).toBe("7890");
  expect(() => normalizeMarketProxy("http://user@localhost:7890")).toThrow(/HTTP or HTTPS/);
});

it("imports chunked ZIPs and folders, keeps license files, and leaves the pet usable after a failed import", async () => {
  const { directory, invoke } = await backend();
  const manifest = (displayName) => JSON.stringify({
    id: "sample", displayName, author: "Artist", spritesheetPath: "images/atlas.png",
  });
  const sprite = pngAtlas();
  const zip = makeZip([
    { name: "pet.json", data: manifest("From ZIP") },
    { name: "images/atlas.png", data: sprite },
    { name: "README.md", data: Buffer.alloc(PET_UPLOAD_CHUNK + 1) },
  ]);
  const upload = (bytes, files) => {
    const { value: id } = invoke("beginPetImport", { size: bytes.length, files });
    for (let offset = 0; offset < bytes.length; offset += PET_UPLOAD_CHUNK) {
      const part = bytes.subarray(offset, offset + PET_UPLOAD_CHUNK);
      expect(invoke("uploadPetChunk", { id, offset, data: part.toString("base64") }).value).toBe(offset + part.length);
    }
    return invoke("finishPetImport", { id }).value;
  };
  const jobState = () => invoke("status").job?.state;
  expect(invoke("beginPetImport", { size: PET_PACKAGE_LIMIT + 1 }).error).toMatch(/16 MiB/);
  expect(invoke("beginPetImport", { size: 1, files: [{ name: "../pet.json", size: 1 }] }).error).toMatch(/unsafe path/);
  const { value: id } = invoke("beginPetImport", { size: 3 });
  expect(invoke("uploadPetChunk", { id, offset: 1, data: "AAAA" }).error).toMatch(/chunk/);
  expect(invoke("finishPetImport", { id }).error).toMatch(/incomplete/);
  invoke("cancelPetImport", { id });
  expect(upload(zip)).toMatchObject({ kind: "import", state: "working" });
  await expect.poll(jobState).toBe("complete");
  expect(invoke("status").selected).toMatchObject({ key: "local:sample", name: "From ZIP", author: "Artist" });

  const folder = [
    ["pet.json", Buffer.from(manifest("From folder"))],
    ["images/atlas.png", pngAtlas(2)],
    ["LICENSE.txt", Buffer.from("Creator permission")],
  ];
  upload(Buffer.concat(folder.map(([, data]) => data)), folder.map(([name, data]) => ({ name, size: data.length })));
  await expect.poll(jobState).toBe("complete");
  expect(invoke("details", { key: "local:sample" }).licenses).toEqual([
    { name: "LICENSE.txt", text: "Creator permission" },
  ]);
  upload(Buffer.alloc(24));
  await expect.poll(jobState).toBe("failed");
  expect(invoke("status").selected).toMatchObject({ key: "local:sample", name: "From folder", version: 2 });
  const restored = await createLibrary(directory);
  expect(await restored.sprite("local:sample")).toEqual(folder[1][1]);
  expect(restored.list().filter((pet) => pet.market === "local")).toHaveLength(1);
}, 10_000);

it("submits the market proxy and uploads chosen folder files from the management page", async () => {
  const dom = new JSDOM('<main id="pet"></main>', { url: "https://host.test/" });
  cleanup.push(() => dom.window.close());
  vi.stubGlobal("AbortController", dom.window.AbortController);
  const root = dom.window.document.querySelector("main");
  const state = {
    selected: null, pets: [], job: null, windowError: "",
    activity: { epoch: "page", revision: 0, running: 0, waiting: 0, notifications: [] },
    settings: { size: 192, marketProxy: "" }, capabilities: { windows: false },
  };
  const invoke = vi.fn(async (method, input) => {
    if (method === "status") return structuredClone(state);
    if (method === "search") return { pets: [], hasMore: false };
    if (method === "saveMarketProxy") {
      if (input.address.startsWith("socks5:")) return { error: "invalidProxy" };
      state.settings.marketProxy = input.address;
      return { address: input.address };
    }
    if (method === "beginPetImport") return { value: "upload-one" };
    if (method === "uploadPetChunk") return { value: Buffer.from(input.data, "base64").length };
    if (method === "finishPetImport") {
      state.job = { id: "job-one", kind: "import", state: "complete" };
      return { value: state.job };
    }
    throw new Error(`Unexpected method ${method}`);
  });
  cleanup.push(mount(root, { locale: "zh-CN", signal: new AbortController().signal, backend: { invoke } }));
  const proxy = "http://127.0.0.1:7890";
  root.querySelector(".proxy-address").value = proxy;
  root.querySelector(".proxy-form").dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  await expect.poll(() => root.querySelector(".proxy-message").textContent).toContain("已保存");
  expect(invoke).toHaveBeenCalledWith("saveMarketProxy", { address: proxy });
  expect(invoke.mock.calls.filter(([method]) => method === "search")).toHaveLength(2);
  root.querySelector(".proxy-address").value = "socks5://127.0.0.1:1080";
  root.querySelector(".proxy-form").dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  await expect.poll(() => root.querySelector(".proxy-message").textContent).toContain("HTTP／混合端口");

  const file = (relativePath, contents) => Object.assign(new Blob([contents]), {
    webkitRelativePath: relativePath,
  });
  const input = root.querySelector(".pet-folder");
  const sheet = "png bytes";
  const manifest = '{"spritesheetPath":"atlas.png"}';
  Object.defineProperty(input, "files", { value: [
    file("sample/pet.json", manifest),
    file("sample/atlas.png", sheet),
    file("sample/unrelated.exe", "ignored"),
  ] });
  input.dispatchEvent(new dom.window.Event("change"));
  await expect.poll(() => root.querySelector(".import-message").textContent).toContain("已导入并启用");
  expect(invoke).toHaveBeenCalledWith("beginPetImport", {
    size: manifest.length + sheet.length,
    files: [{ name: "pet.json", size: manifest.length }, { name: "atlas.png", size: sheet.length }],
  });
  expect(invoke).toHaveBeenCalledWith("uploadPetChunk", {
    id: "upload-one", offset: 0, data: Buffer.from(manifest + sheet).toString("base64"),
  });
  expect(invoke).toHaveBeenCalledWith("finishPetImport", { id: "upload-one" });
});
