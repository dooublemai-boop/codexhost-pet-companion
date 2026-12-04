import { JSDOM } from "jsdom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_PET_KEY, MAID_PET_KEY } from "../backend/builtin.mjs";

const { renderers } = vi.hoisted(() => ({ renderers: new Map() }));
vi.mock("../shared/sprite.mjs", async (original) => ({
  ...await original(),
  spriteBlob: vi.fn(async () => new Blob(["test image"])),
  createSprite: vi.fn(async (canvas) => {
    const renderer = {
      setState: vi.fn(), dispose: vi.fn(),
      thumbnail: () => "data:image/png;base64,test", avatar: () => "data:image/png;base64,avatar",
    };
    renderers.set(canvas, renderer);
    return renderer;
  }),
}));

let dom;
const cleanup = [];
beforeEach(() => renderers.clear());
afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose();
  dom?.window.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const otter = { key: DEFAULT_PET_KEY, name: "CodexHost Otter", builtin: true, renderer: "otter", digest: "otter" };
const maid = { key: MAID_PET_KEY, name: "Otter Maid", builtin: true, renderer: "otter-maid", digest: "maid" };
const initial = () => ({
  selected: maid, pets: [otter, maid], windowError: "",
  activity: { epoch: "maid-ui", revision: 0, running: 0, waiting: 0, sessions: [], notifications: [] },
  settings: { size: 192, hoverExpand: true, showStatus: true }, capabilities: { windows: true },
});
const setup = () => {
  vi.useFakeTimers();
  dom = new JSDOM("<main id='pet'></main>", { url: "http://127.0.0.1/token/" });
  vi.stubGlobal("window", dom.window);
  vi.stubGlobal("document", dom.window.document);
  vi.stubGlobal("navigator", dom.window.navigator);
  vi.stubGlobal("AbortController", dom.window.AbortController);
  vi.stubGlobal("CustomEvent", dom.window.CustomEvent);
  vi.stubGlobal("sessionStorage", dom.window.sessionStorage);
  return document.querySelector("main");
};
const pointer = (target, type, pointerType = "mouse") => {
  const event = new dom.window.Event(type, { bubbles: type === "pointermove", cancelable: true });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  target.dispatchEvent(event);
};
const floating = async (state = initial()) => {
  const root = setup();
  dom.window.codexhostWindow = { clickThroughSupported: false };
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("EventSource", undefined);
  vi.stubGlobal("fetch", async () => Response.json(state));
  vi.resetModules();
  await import("../window/index.mjs");
  cleanup.push(() => dom.window.dispatchEvent(new dom.window.Event("pagehide")));
  await vi.advanceTimersByTimeAsync(0);
  const canvas = root.querySelector("canvas");
  return { state, root, pet: root.querySelector(".pet-button"), renderer: renderers.get(canvas) };
};

it("waves only over the pet body and preserves the task panel hover behavior", async () => {
  const state = initial();
  state.activity.sessions = [
    { threadId: "parent", title: "Parent", state: "running" },
    { threadId: "child", parentThreadId: "parent", title: "Child", state: "running" },
  ];
  const { root, pet, renderer } = await floating(state);
  const companion = root.querySelector(".companion");
  const panel = root.querySelector(".session-panel");
  expect(renderer.setState).toHaveBeenLastCalledWith("idle", { running: 0, hover: false });
  pointer(companion, "pointerenter");
  pointer(pet, "pointerenter");
  expect(renderer.setState).toHaveBeenLastCalledWith("idle", { running: 0, hover: true });
  await vi.advanceTimersByTimeAsync(220);
  expect(panel.hidden).toBe(false);
  const rail = panel.querySelector(".subagents-rail");
  expect(panel.querySelectorAll(".session-card")).toHaveLength(1);
  pointer(pet, "pointerleave");
  pointer(rail, "pointermove");
  rail.click();
  expect(rail.getAttribute("aria-expanded")).toBe("true");
  expect(renderer.setState).toHaveBeenLastCalledWith("idle", { running: 0, hover: false });
  expect(panel.hidden).toBe(false);
  pointer(companion, "pointerleave");
  await vi.advanceTimersByTimeAsync(371);
  expect(panel.hidden).toBe(true);
});

it("passes running counts independently of the waiting status and applies changes while hovered", async () => {
  const { state, pet, renderer, root } = await floating();
  pointer(pet, "pointerenter");
  state.activity.running = 1;
  state.activity.waiting = 1;
  await vi.advanceTimersByTimeAsync(1500);
  expect(root.querySelector(".status").dataset.state).toBe("waiting");
  expect(renderer.setState).toHaveBeenLastCalledWith("waiting", { running: 1, hover: true });
  pointer(pet, "pointerleave");
  expect(renderer.setState).toHaveBeenLastCalledWith("waiting", { running: 1, hover: false });
  pointer(pet, "pointerenter");
  state.activity.running = 0;
  await vi.advanceTimersByTimeAsync(1500);
  expect(renderer.setState).toHaveBeenLastCalledWith("waiting", { running: 0, hover: true });
});

it("plays only new completed or failed events once in the floating pet", async () => {
  const state = initial();
  const { renderer } = await floating(state);
  state.activity.revision = 2;
  state.activity.notifications = [
    { threadId: "task-1", key: "done", kind: "completed", revision: 2 },
  ];
  await vi.advanceTimersByTimeAsync(1500);
  expect(renderer.setState).toHaveBeenLastCalledWith("success", {
    running: 0,
    hover: false,
    result: { ...state.activity.notifications[0], epoch: "maid-ui" },
  });
  state.activity.revision = 3;
  state.activity.notifications.push(
    { threadId: "task-1", key: "failed", kind: "failed", revision: 3 },
  );
  await vi.advanceTimersByTimeAsync(1500);
  expect(renderer.setState).toHaveBeenLastCalledWith("error", {
    running: 0,
    hover: false,
    result: { ...state.activity.notifications[1], epoch: "maid-ui" },
  });
  await vi.advanceTimersByTimeAsync(1500);
  expect(renderer.setState).toHaveBeenLastCalledWith("error", { running: 0, hover: false });
});

it("keeps pet hover separate from panel settings and clears it on cancel and window blur", async () => {
  const state = initial();
  state.settings.hoverExpand = false;
  const { root, pet, renderer } = await floating(state);
  pointer(pet, "pointerenter", "touch");
  expect(renderer.setState).toHaveBeenLastCalledWith("idle", { running: 0, hover: false });
  pointer(root.querySelector(".companion"), "pointerenter");
  pointer(pet, "pointerenter");
  await vi.advanceTimersByTimeAsync(220);
  expect(root.querySelector(".session-panel").hidden).toBe(true);
  expect(renderer.setState).toHaveBeenLastCalledWith("idle", { running: 0, hover: true });
  pointer(pet, "pointercancel");
  expect(renderer.setState).toHaveBeenLastCalledWith("idle", { running: 0, hover: false });
  pointer(pet, "pointerenter");
  dom.window.dispatchEvent(new dom.window.Event("blur"));
  expect(renderer.setState).toHaveBeenLastCalledWith("idle", { running: 0, hover: false });
});

it("labels both built-ins correctly, restores the default and previews hover/running on the management page", async () => {
  const root = setup();
  const state = initial();
  let localeListener;
  const invoke = vi.fn(async (method, params) => {
    if (method === "status") return structuredClone(state);
    if (method === "search") return { pets: [], hasMore: false };
    if (method === "configure") {
      state.selected = params.selectedKey ? state.pets.find((pet) => pet.key === params.selectedKey) : otter;
      return structuredClone(state);
    }
    throw new Error(`Unexpected method ${method}`);
  });
  const { mount } = await import("../page/index.mjs");
  cleanup.push(mount(root, {
    locale: "zh-CN", signal: new AbortController().signal, backend: { invoke },
    onLocaleChange: (listener) => { localeListener = listener; return () => {}; },
  }));
  await vi.advanceTimersByTimeAsync(0);
  const canvas = root.querySelector(".current-preview canvas");
  const renderer = renderers.get(canvas);
  expect(root.querySelector(".current-name").textContent).toBe("水獭女仆");
  expect([...root.querySelectorAll(".pet-card h3")].map((node) => node.textContent)).toEqual(["CodexHost 水獭", "水獭女仆"]);
  expect([...root.querySelectorAll(".pet-card .quiet")].every((button) => button.hidden)).toBe(true);
  expect(root.querySelector(".library-count").textContent).toBe("0 / 64");
  expect(root.querySelector(".clear").disabled).toBe(false);
  pointer(canvas, "pointerenter");
  expect(renderer.setState).toHaveBeenLastCalledWith("idle", { running: 0, hover: true });
  state.activity.running = 1;
  state.activity.waiting = 1;
  await vi.advanceTimersByTimeAsync(2500);
  expect(renderer.setState).toHaveBeenLastCalledWith("waiting", { running: 1, hover: true });
  pointer(canvas, "pointerleave");
  expect(renderer.setState).toHaveBeenLastCalledWith("waiting", { running: 1, hover: false });
  localeListener("en-US");
  expect(root.querySelector(".current-name").textContent).toBe("Otter Maid");
  root.querySelector(".clear").click();
  await vi.advanceTimersByTimeAsync(0);
  expect(invoke).toHaveBeenCalledWith("configure", { selectedKey: "" });
  expect(root.querySelector(".current-name").textContent).toBe("CodexHost Otter");
  expect(root.querySelector(".clear").disabled).toBe(true);
  root.querySelectorAll(".pet-card .card-actions button")[2].click();
  await vi.advanceTimersByTimeAsync(0);
  expect(invoke).toHaveBeenCalledWith("configure", { selectedKey: MAID_PET_KEY });
  expect(root.querySelector(".current-name").textContent).toBe("Otter Maid");
});

it("keeps result playback separate from notification acknowledgement on the management page", async () => {
  const root = setup();
  const state = initial();
  const invoke = vi.fn(async (method) => {
    if (method === "status") return structuredClone(state);
    if (method === "search") return { pets: [], hasMore: false };
    throw new Error(`Unexpected method ${method}`);
  });
  const { mount } = await import("../page/index.mjs");
  cleanup.push(mount(root, {
    locale: "zh-CN", signal: new AbortController().signal, backend: { invoke },
  }));
  await vi.advanceTimersByTimeAsync(0);
  const renderer = renderers.get(root.querySelector(".current-preview canvas"));
  const completed = { threadId: "task-1", key: "done", kind: "completed", revision: 1 };
  state.activity.revision = 1;
  state.activity.notifications = [completed];
  await vi.advanceTimersByTimeAsync(2500);
  expect(renderer.setState).toHaveBeenLastCalledWith("success", {
    running: 0,
    hover: false,
    result: { ...completed, epoch: "maid-ui" },
  });
  root.querySelector(".ack").click();
  await vi.advanceTimersByTimeAsync(0);
  await Promise.resolve();
  await Promise.resolve();
  expect(renderer.setState).toHaveBeenLastCalledWith("idle", { running: 0, hover: false });
});
