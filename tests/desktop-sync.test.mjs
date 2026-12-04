import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { activate } from "../backend/index.mjs";
import { extractDesktopReadIds, mergeActivityWithDesktop, sanitizeDesktopSync } from "../shared/desktop-sync.mjs";
import { groupSessionFamilies } from "../shared/session-families.mjs";
import { floatingSessionTiers } from "../shared/session-visibility.mjs";

const cleanups = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

it("cleans and bounds Desktop sync input", () => {
  const clean = sanitizeDesktopSync({
    parents: { self: "self", ok: "parent", bad: 42 },
    nodes: { task: { harnessId: "codex", status: "running", archived: false, title: "task" }, invalid: { status: "wat" } },
    unread: { task: false, invalid: null },
  });
  expect(clean.parents).toEqual({ ok: "parent" });
  expect(clean.nodes).toMatchObject({ task: { status: "running" }, invalid: { status: "unknown" } });
  expect(clean.unread).toEqual({ task: false });
  expect(sanitizeDesktopSync({ disconnect: true })).toEqual({ disconnect: true, parents: {}, nodes: {}, unread: {} });
});

it("adds real parent links and folds child sessions into the parent family", () => {
  const activity = { sessions: [{ threadId: "root", state: "running" }, { threadId: "worker", state: "running" }], notifications: [] };
  const merged = mergeActivityWithDesktop(activity, { parents: { worker: "root" }, nodes: {}, unread: {} });
  expect(merged.sessions[1].parentThreadId).toBe("root");
  expect(groupSessionFamilies(merged.sessions)).toMatchObject([{ session: { threadId: "root" }, agents: [{ threadId: "worker" }] }]);
  expect(floatingSessionTiers(groupSessionFamilies(merged.sessions), merged, new Map()).active[0].agents).toHaveLength(1);
});

it("seeds active sessions with ancestors and counters without fabricating completion notifications", () => {
  const desktop = {
    parents: { worker: "root", grandchild: "worker" },
    nodes: {
      root: { harnessId: "codex", status: "idle", archived: false, title: "root" },
      worker: { harnessId: "agent-x", harnessName: "Agent X", status: "running", archived: false, updatedAtMs: 4000 },
      grandchild: { harnessId: "codex", status: "waiting", archived: false, updatedAtMs: 5000 },
      archived: { harnessId: "codex", status: "running", archived: true },
    }, unread: {},
  };
  const merged = mergeActivityWithDesktop({ running: 0, waiting: 0, sessions: [], notifications: [] }, desktop);
  expect(merged.sessions.map(({ threadId }) => threadId)).toEqual(["grandchild", "worker", "root"]);
  expect(merged.sessions.find(({ threadId }) => threadId === "grandchild")).toMatchObject({ parentThreadId: "worker", state: "waiting" });
  expect(merged.sessions.find(({ threadId }) => threadId === "worker")).toMatchObject({ parentThreadId: "root", harness: { name: "Agent X" } });
  expect(merged.running).toBe(1);
  expect(merged.waiting).toBe(1);
  expect(merged.notifications).toEqual([]);
  const idleTree = { ...desktop, nodes: { ...desktop.nodes, worker: { ...desktop.nodes.worker, status: "idle" }, grandchild: { ...desktop.nodes.grandchild, status: "idle" } } };
  expect(mergeActivityWithDesktop({ running: 0, waiting: 0, sessions: [], notifications: [] }, idleTree).sessions).toEqual([]);
});

it("prefers updated Host sessions while filling only missing hierarchy and title", () => {
  const host = { threadId: "worker", title: "", project: "/repo", state: "waiting", harness: { id: "codex", name: "Codex" } };
  const result = mergeActivityWithDesktop({ sessions: [host], notifications: [] }, {
    parents: { worker: "root" }, nodes: { worker: { title: "fallback", status: "running" } }, unread: {},
  });
  expect(result.sessions[0]).toMatchObject({ threadId: "worker", parentThreadId: "root", title: "fallback", project: "/repo", state: "waiting" });
});

it("exposes explicit Desktop read ids and lets native read state override local markers", () => {
  const family = { session: { threadId: "done" }, agents: [] };
  const activity = { epoch: "e", notifications: [{ threadId: "done", revision: 1 }] };
  const tiers = floatingSessionTiers([family], activity, new Map(), new Map([["done", false]]));
  expect(tiers.completed).toEqual([]);
  expect(floatingSessionTiers([family], activity, new Map([["done", { epoch: "e", revision: 1 }]]), new Map([["done", true]])).completed).toHaveLength(1);
  expect(extractDesktopReadIds({ unread: { done: false, other: true, unknown: null } })).toEqual(["done"]);
});

it("runs the browser Desktop bridge once, debounces updates, contains errors, and cleans subscriptions", async () => {
  vi.useFakeTimers();
  const script = await readFile("desktop/index.js", "utf8");
  const define = vi.fn((extension) => extension);
  const subscriptions = [];
  const invoke = vi.fn(async () => {});
  let tree;
  let rows;
  let unread;
  const api = {
    backend: { invoke },
    threads: {
      watchTree(callback) { tree = callback; const off = vi.fn(); subscriptions.push(off); return off; },
      watchUnread(ids, callback) { unread = callback; expect(ids).toContain("local"); const off = vi.fn(); subscriptions.push(off); return off; },
    },
    sidebar: { observeRows(callback) { rows = callback; const off = vi.fn(); subscriptions.push(off); return off; } },
    harnesses: { describe: () => ({ name: "Codex" }) },
  };
  runInNewContext(script, { define, setTimeout, clearTimeout });
  expect(define).toHaveBeenCalledTimes(1);
  const cleanup = define.mock.calls[0][0].activate(api);
  tree({ parents: { child: "parent" }, nodes: { parent: { harnessId: "codex", status: "idle", archived: false }, child: { harnessId: "codex", status: "running", archived: false } } });
  rows([{ isLocal: true, threadId: "local" }]);
  await vi.advanceTimersByTimeAsync(120);
  unread({ child: false, local: true });
  await vi.advanceTimersByTimeAsync(100);
  await Promise.resolve();
  expect(invoke).toHaveBeenCalledWith("syncDesktop", expect.objectContaining({ parents: { child: "parent" }, unread: { child: false, local: true } }));
  expect(() => tree(null)).not.toThrow();
  cleanup();
  expect(subscriptions.every((unsubscribe) => unsubscribe.mock.calls.length === 1)).toBe(true);
  expect(invoke).toHaveBeenLastCalledWith("syncDesktop", { disconnect: true });
  expect(vi.getTimerCount()).toBe(0);
});

it("allows seeded sessions through backend harness and open checks, then clears on disconnect", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "desktop-sync-"));
  cleanups.push(() => rm(directory, { recursive: true, force: true }));
  const handlers = new Map();
  let url;
  const opened = vi.fn();
  const close = await activate({
    extensionDir: path.resolve("."), dataDir: directory,
    readSettings: async () => ({}), writeSettings: async (settings) => settings,
    activity: { read: async () => ({ epoch: "e", revision: 1, running: 0, waiting: 0, sessions: [], notifications: [] }) },
    harnesses: { describe: async (id) => ({ id, name: "Codex" }) },
    windows: { available: true, open: async ({ url: value }) => { url = value; }, close: async () => {}, openSession: opened },
    handle: (name, handler) => handlers.set(name, handler),
  });
  cleanups.push(close);
  await vi.waitFor(() => expect(url).toBeTruthy());
  await handlers.get("syncDesktop")({ parents: {}, nodes: { active: { harnessId: "codex", status: "running", archived: false, title: "Active" } }, unread: {} });
  expect((await (await fetch(new URL("state", url))).json()).activity.sessions).toMatchObject([{ threadId: "active", state: "running" }]);
  expect(await (await fetch(new URL("harness?id=codex", url))).json()).toMatchObject({ name: "Codex" });
  await fetch(new URL("action", url), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "open", threadId: "active" }) });
  expect(opened).toHaveBeenCalledWith("active");
  await handlers.get("syncDesktop")({ disconnect: true });
  expect((await (await fetch(new URL("state", url))).json()).activity.sessions).toEqual([]);
});

it("keeps seeded ancestor parents inside the 32-session cap and preserves nodes without updatedAtMs", async () => {
  const filler = Array.from({ length: 31 }, (_, i) => ({
    threadId: `done-${i}`, title: `Done ${i}`, project: "demo", state: "completed", updatedAt: i,
  }));
  const merged = mergeActivityWithDesktop({ sessions: filler, running: 0, waiting: 0, notifications: [] }, {
    parents: { activeChild: "idleParent" },
    nodes: {
      idleParent: { harnessId: "codex", status: "idle", archived: false, title: "Parent" },
      activeChild: { harnessId: "pi", status: "running", archived: false, title: "Child" },
    },
    unread: {},
  });
  expect(merged.sessions).toHaveLength(32);
  expect(merged.sessions.map(({ threadId }) => threadId)).toEqual(expect.arrayContaining(["activeChild", "idleParent"]));

  vi.useFakeTimers();
  const script = await readFile("desktop/index.js", "utf8");
  const define = vi.fn((extension) => extension);
  const invoke = vi.fn(async () => {});
  let tree;
  runInNewContext(script, { define, setTimeout, clearTimeout });
  const cleanup = define.mock.calls[0][0].activate({
    backend: { invoke },
    threads: { watchTree(callback) { tree = callback; return () => {}; } },
    harnesses: { describe: async () => ({ name: "Async Harness" }) },
  });
  tree({
    parents: { codexChild: "codexParent" },
    nodes: {
      codexParent: { harnessId: "codex", status: "idle", archived: false },
      codexChild: { harnessId: "custom", status: "idle", archived: false },
    },
  });
  await vi.advanceTimersByTimeAsync(120);
  await Promise.resolve();
  await vi.advanceTimersByTimeAsync(120);
  expect(invoke).toHaveBeenLastCalledWith("syncDesktop", expect.objectContaining({
    parents: { codexChild: "codexParent" },
    nodes: expect.objectContaining({
      codexChild: expect.objectContaining({ harnessName: "Async Harness" }),
    }),
  }));
  cleanup();
});
