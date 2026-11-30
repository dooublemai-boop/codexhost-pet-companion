import { afterEach, expect, it, vi } from "vitest";
import { createMaid } from "../shared/maid.mjs";
import { createSprite } from "../shared/sprite.mjs";

const cleanup = [];
afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose();
  vi.unstubAllGlobals();
});

const fixture = (reduced = false, reactions = false) => {
  let now = 0;
  let nextId = 0;
  const requests = new Map();
  vi.stubGlobal("performance", { now: () => now });
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
  vi.stubGlobal("requestAnimationFrame", (callback) => {
    requests.set(++nextId, callback);
    return nextId;
  });
  vi.stubGlobal("cancelAnimationFrame", (id) => requests.delete(id));
  const contexts = [];
  const doc = {
    hidden: false,
    createElement() {
      const context = {
        clearRect: vi.fn(), drawImage: vi.fn(), beginPath: vi.fn(),
        arc: vi.fn(), fill: vi.fn(), stroke: vi.fn(),
      };
      contexts.push(context);
      return { ownerDocument: doc, getContext: () => context, toDataURL: () => "data:image/png;base64,test" };
    },
  };
  const canvas = doc.createElement("canvas");
  const image = { naturalWidth: 1536, naturalHeight: reactions ? 2912 : 1248 };
  const controller = new AbortController();
  const renderer = createMaid(canvas, image, controller.signal);
  cleanup.push(() => renderer.dispose());
  const advance = (milliseconds) => {
    now += milliseconds;
    const callbacks = [...requests.values()];
    requests.clear();
    callbacks.forEach((callback) => callback(now));
  };
  const frame = () => contexts[0].drawImage.mock.lastCall.slice(1, 3);
  return { renderer, canvas, image, controller, contexts, doc, requests, advance, frame };
};

it("blinks gently at rest and loops the four wave poses while hovered", () => {
  const { renderer, advance, frame } = fixture();
  expect(frame()).toEqual([0, 0]);
  advance(3980);
  expect(frame()).toEqual([384, 0]);
  advance(160);
  expect(frame()).toEqual([0, 0]);
  renderer.setState("idle", { hover: true });
  expect(frame()).toEqual([0, 416]);
  for (const column of [1, 2, 3, 2, 1, 0]) {
    advance(180);
    expect(frame()).toEqual([column * 384, 416]);
  }
  renderer.setState("idle", { hover: false });
  expect(frame()).toEqual([0, 0]);
});

it("keeps repairing across hover and mixed running/waiting states, then resumes the hovered wave", () => {
  const { renderer, advance, frame } = fixture();
  renderer.setState("working", { hover: true });
  expect(frame()).toEqual([0, 832]);
  renderer.setState("waiting", { running: 2, hover: true });
  advance(240);
  expect(frame()).toEqual([384, 832]);
  renderer.setState("waiting", { running: 2, hover: false });
  advance(240);
  expect(frame()).toEqual([768, 832]);
  advance(240);
  expect(frame()).toEqual([1152, 832]);
  advance(240);
  expect(frame()).toEqual([0, 832]);
  renderer.setState("waiting", { running: 0, hover: true });
  expect(frame()).toEqual([0, 416]);
  renderer.setState("success");
  expect(frame()).toEqual([0, 0]);
});

it("renders static state poses for reduced motion and stops on abort", () => {
  const { renderer, controller, contexts, advance, frame, requests } = fixture(true);
  renderer.setState("working", { running: 1, hover: true });
  advance(5500);
  expect(frame()).toEqual([0, 832]);
  const count = contexts[0].drawImage.mock.calls.length;
  controller.abort();
  expect(requests.size).toBe(0);
  advance(1000);
  renderer.setState("idle");
  expect(contexts[0].drawImage).toHaveBeenCalledTimes(count);
});

it("plays a timed crying reaction, lets a failure interrupt celebration, and restores repair", () => {
  const { renderer, advance, frame } = fixture(false, true);
  const completed = { kind: "completed", epoch: "e", threadId: "t", key: "c", revision: 1 };
  const failed = { kind: "failed", epoch: "e", threadId: "t", key: "f", revision: 2 };
  renderer.setState("idle", { result: completed });
  expect(frame()).toEqual([0, 5 * 416]);
  advance(520);
  expect(frame()).toEqual([2 * 384, 5 * 416]);
  renderer.setState("idle", { result: failed });
  expect(frame()).toEqual([0, 3 * 416]);
  advance(240);
  expect(frame()).toEqual([384, 3 * 416]);
  const laterSuccess = { ...completed, key: "later", revision: 3 };
  renderer.setState("working", { running: 1, result: laterSuccess });
  expect(frame()).toEqual([384, 3 * 416]);
  advance(4000);
  expect(frame()).toEqual([0, 2 * 416]);
  renderer.setState("working", { running: 1, result: laterSuccess });
  expect(frame()).toEqual([0, 2 * 416]);
});

it("holds a static reaction pose for reduced motion without restarting on a duplicate result", () => {
  const { renderer, advance, frame } = fixture(true, true);
  const failed = { kind: "failed", epoch: "e", threadId: "t", key: "f", revision: 2 };
  renderer.setState("idle", { result: failed });
  expect(frame()).toEqual([2 * 384, 3 * 416]);
  advance(400);
  renderer.setState("idle", { result: failed });
  expect(frame()).toEqual([2 * 384, 3 * 416]);
  advance(3600);
  expect(frame()).toEqual([0, 0]);
  renderer.setState("error", { result: failed });
  expect(frame()).toEqual([0, 0]);
});

it("coalesces nearby successes, finishes at three seconds, and restores the latest hover state", () => {
  const { renderer, advance, frame } = fixture(false, true);
  const completed = { kind: "completed", epoch: "e", threadId: "t", key: "c", revision: 1 };
  renderer.setState("working", { running: 2, result: completed });
  advance(520);
  expect(frame()).toEqual([2 * 384, 5 * 416]);
  const next = { ...completed, key: "another-turn", revision: 2 };
  renderer.setState("success", { hover: true, result: next });
  expect(frame()).toEqual([2 * 384, 5 * 416]);
  advance(1320);
  expect(frame()).toEqual([2 * 384, 6 * 416]);
  advance(1160);
  expect(frame()).toEqual([0, 416]);
  renderer.setState("success", { hover: true, result: completed });
  renderer.setState("success", { hover: true, result: next });
  expect(frame()).toEqual([0, 416]);
});

it("expires hidden reactions and stops animation callbacks when disposed", () => {
  const { renderer, advance, frame, doc, contexts, requests } = fixture(false, true);
  doc.hidden = true;
  renderer.setState("working", {
    running: 1,
    result: { kind: "failed", epoch: "e", threadId: "t", key: "f", revision: 1 },
  });
  advance(5000);
  expect(contexts[0].drawImage).toHaveBeenCalledTimes(1);
  doc.hidden = false;
  advance(16);
  expect(frame()).toEqual([0, 832]);
  renderer.dispose();
  expect(requests.size).toBe(0);
});

it("keeps legacy artwork usable and ignores approval, question and persistent success statuses", () => {
  const { renderer, frame } = fixture();
  renderer.setState("working", {
    running: 1,
    result: { kind: "failed", epoch: "e", threadId: "t", key: "f", revision: 1 },
  });
  expect(frame()).toEqual([0, 832]);
  const full = fixture(false, true);
  for (const kind of ["approval", "question", "toString"]) {
    full.renderer.setState("success", {
      result: { kind, epoch: "e", threadId: "t", key: kind, revision: 1 },
    });
    expect(full.frame()).toEqual([0, 0]);
  }
});

it("exports the idle thumbnail and a cropped notification avatar from the maid scene", () => {
  const { renderer, contexts, image } = fixture();
  expect(renderer.thumbnail()).toMatch(/^data:image\/png/u);
  expect(contexts[1].drawImage).toHaveBeenCalledWith(image, 0, 0, 384, 416, 0, 0, 192, 208);
  expect(renderer.avatar()).toMatch(/^data:image\/png/u);
  expect(contexts[2].drawImage).toHaveBeenCalledWith(image, 68, 24, 248, 248, 0, 0, 64, 64);
  expect(contexts[2].arc).toHaveBeenCalled();
});

it("dispatches the custom sheet through createSprite and refuses standard-atlas interpretation", async () => {
  const { canvas, image } = fixture();
  vi.stubGlobal("Image", class {
    naturalWidth = image.naturalWidth;
    naturalHeight = image.naturalHeight;
    async decode() {}
  });
  const renderer = await createSprite(canvas, "maid.webp", undefined, "otter-maid");
  cleanup.push(() => renderer.dispose());
  expect(renderer.avatar()).toMatch(/^data:image\/png/u);
  await expect(createSprite(canvas, "maid.webp")).rejects.toThrow("Invalid sprite atlas");
  expect(() => createMaid(canvas, { naturalWidth: 1536, naturalHeight: 2288 })).toThrow("scene sheet");
});
