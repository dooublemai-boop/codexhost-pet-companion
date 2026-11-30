import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";

let dom;
let fetchMock;
let openedActions;
let fixtureState;
afterEach(() => {
  dom?.window.dispatchEvent(new dom.window.Event("pagehide"));
  dom?.window.close();
  fixtureState = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const mountWindow = async (activity = {}) => {
  vi.useFakeTimers();
  dom = new JSDOM("<main id='pet'></main>", { url: "http://127.0.0.1/window/" });
  dom.window.codexhostWindow = { clickThroughSupported: false };
  vi.stubGlobal("window", dom.window);
  vi.stubGlobal("document", dom.window.document);
  vi.stubGlobal("navigator", dom.window.navigator);
  vi.stubGlobal("AbortController", dom.window.AbortController);
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  openedActions = [];
  fixtureState = {
    selected: null,
    settings: { size: 192, hoverExpand: true, showStatus: true, lockPosition: false },
    activity: { epoch: "hover-test", revision: 4, running: 1, waiting: 0, sessions: [], notifications: [], ...activity },
  };
  fetchMock = vi.fn(async (resource, options = {}) => {
    if (resource === "state") return Response.json(fixtureState);
    if (resource === "harness?id=codex") return Response.json({ id: "codex", name: "Codex" });
    if (resource === "action") {
      openedActions.push(JSON.parse(options.body));
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected window request: ${resource}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.resetModules();
  await import("../window/index.mjs");
  await vi.waitFor(() => expect(document.querySelector(".status strong").textContent).not.toBe(""), { timeout: 1000 });
  return dom.window.document.querySelector(".companion");
};

const dispatch = (target, type, properties = {}) => {
  const event = new dom.window.Event(type, { bubbles: true, cancelable: true });
  for (const [key, value] of Object.entries(properties))
    Object.defineProperty(event, key, { value });
  target.dispatchEvent(event);
};

const advance = async (milliseconds) => {
  await vi.advanceTimersByTimeAsync(milliseconds);
  await Promise.resolve();
};

it("overlaps every dispatched Agent below its parent session, only when needed", async () => {
  const parent = {
    threadId: "parent", title: "Parent task", project: "demo", harness: { id: "codex", name: "Codex" },
    state: "running", updatedAt: 5,
  };
  const otherParent = { ...parent, threadId: "other-parent", title: "Independent task" };
  const sessions = [parent, otherParent];
  const agents = Array.from({ length: 4 }, (_, index) => ({
    threadId: `agent-${index + 1}`, parentThreadId: parent.threadId, title: `Child task ${index + 1}`,
    project: "demo", harness: { id: "codex", name: "Codex" }, state: "running", updatedAt: 4 - index,
  }));
  const companion = await mountWindow({ sessions });
  dispatch(companion, "pointerenter", { pointerType: "mouse" });
  await advance(220);

  expect(document.querySelectorAll(".session-card")).toHaveLength(2);
  const [parentCard, otherCard] = document.querySelectorAll(".session-card");
  const parentButton = parentCard.querySelector(".session");
  const strip = parentCard.querySelector(".agent-strip");
  const summary = document.querySelector(".agent-summary");
  expect(strip.hidden).toBe(true);
  expect(strip.childElementCount).toBe(0);
  expect(parentButton.querySelector("strong").textContent).toBe("Parent task");

  sessions.splice(0, sessions.length, parent, ...agents, otherParent);
  sessions.push(...agents);
  fixtureState.activity.sessions = [parent, ...agents, otherParent];
  fixtureState.activity.revision += 1;
  await advance(1500);
  expect(document.querySelectorAll(".session-card")).toHaveLength(2);
  expect(otherCard.querySelector(".agent-strip").hidden).toBe(true);
  expect(parentButton.nextElementSibling === strip).toBe(true);
  expect(strip.hidden).toBe(false);
  expect(summary.hidden).toBe(true);
  const badges = [...strip.children];
  expect(badges).toHaveLength(agents.length);
  expect(badges.every((badge) => badge.matches("button.agent-badge"))).toBe(true);
  expect(strip.dataset.count).toBe(String(agents.length));
  expect(badges.map((badge) => badge.dataset.summary))
    .toEqual(agents.map((agent) => `${agent.title} · Running`));

  const lastAgent = badges.at(-1);
  const firstAgent = badges[0];
  parentCard.getBoundingClientRect = () => ({ left: 32, top: 96, right: 340, bottom: 220, width: 308, height: 124 });
  document.querySelector(".session-list").getBoundingClientRect = () => ({ left: 30, top: 80, right: 342, bottom: 400, width: 312, height: 320 });
  summary.getBoundingClientRect = () => ({ left: 40, top: 44, right: 218, bottom: 76, width: 178, height: 32 });
  firstAgent.getBoundingClientRect = () => ({ left: 40, top: 120, right: 68, bottom: 148, width: 28, height: 28 });
  lastAgent.getBoundingClientRect = () => ({ left: 300, top: 160, right: 328, bottom: 188, width: 28, height: 28 });
  fixtureState.activity.sessions = [parent, ...agents, otherParent];
  fixtureState.activity.revision += 1;
  await advance(1500);
  for (const [index, badge] of badges.entries())
    badge.getBoundingClientRect = () => ({ left: 40 + 17 * index, top: 120, right: 68 + 17 * index, bottom: 148, width: 28, height: 28 });
  dispatch(firstAgent, "pointerenter", { pointerType: "mouse" });
  expect(summary.querySelector("small").textContent).toBe(firstAgent.dataset.summary);
  dispatch(document, "keydown", { key: "Tab" });
  lastAgent.focus();
  expect(summary.hidden).toBe(false);
  expect(summary.querySelector("small").textContent).toBe(lastAgent.dataset.summary);
  await advance(1500);
  expect(document.activeElement === lastAgent).toBe(true);
  lastAgent.click();
  await Promise.resolve();
  expect(openedActions).toEqual([{ type: "open", threadId: "agent-4" }]);

  dispatch(firstAgent, "pointerdown", { pointerType: "mouse", button: 0 });
  expect(summary.querySelector("small").textContent).toBe(firstAgent.dataset.summary);
  expect(document.activeElement === firstAgent).toBe(false);
  lastAgent.blur();
  dispatch(firstAgent, "pointerleave");
  expect(summary.hidden).toBe(true);

  sessions.splice(1, agents.length);
  fixtureState.activity.sessions = [parent, otherParent];
  fixtureState.activity.revision += 1;
  await advance(1500);
  expect(strip.hidden).toBe(true);
  expect(strip.dataset.count).toBe("0");
  expect(strip.childElementCount).toBe(0);
});

it("keeps stacked Agent badges individually interactive and brings the pointed badge forward", async () => {
  const parent = {
    threadId: "stack-parent", title: "Parent task", project: "demo", harness: { id: "codex", name: "Codex" },
    state: "running", updatedAt: 5,
  };
  const agents = Array.from({ length: 4 }, (_, index) => ({
    threadId: `stack-agent-${index + 1}`, parentThreadId: parent.threadId, title: `Child task ${index + 1}`,
    project: "demo", harness: { id: "codex", name: "Codex" }, state: "running", updatedAt: 4 - index,
  }));
  const companion = await mountWindow({ sessions: [parent, ...agents] });
  dispatch(companion, "pointerenter", { pointerType: "mouse" });
  await advance(220);

  const strip = document.querySelector(".session-card .agent-strip");
  const card = strip.closest(".session-card");
  const summary = document.querySelector(".agent-summary");
  const badges = [...strip.children];
  expect(strip.dataset.count).toBe("4");
  card.getBoundingClientRect = () => ({ left: 32, top: 96, right: 340, bottom: 220, width: 308, height: 124 });
  document.querySelector(".session-list").getBoundingClientRect = () => ({ left: 30, top: 80, right: 342, bottom: 400, width: 312, height: 320 });
  summary.getBoundingClientRect = () => ({ left: 40, top: 44, right: 218, bottom: 76, width: 178, height: 32 });
  const badgeSize = 28;
  const overlap = Number.parseFloat(strip.style.getPropertyValue("--agent-overlap")) || 0;
  const badgeStep = badgeSize - overlap;
  const rowLeft = 11;
  for (const [index, badge] of badges.entries())
    badge.getBoundingClientRect = () => ({ left: 32 + rowLeft + badgeStep * index, top: 120, right: 32 + rowLeft + badgeStep * index + badgeSize, bottom: 120 + badgeSize, width: badgeSize, height: badgeSize });
  expect(badgeStep).toBeLessThanOrEqual(badgeSize);
  expect(badgeStep).toBeGreaterThan(badgeSize - 13);
  expect(rowLeft).toBeLessThanOrEqual(12);
  const lastBadge = badges.at(-1);
  lastBadge.getBoundingClientRect = () => ({ left: 32 + rowLeft + badgeStep * (badges.length - 1), top: 120, right: 32 + rowLeft + badgeStep * (badges.length - 1) + badgeSize, bottom: 120 + badgeSize, width: badgeSize, height: badgeSize });
  for (const [index, badge] of badges.entries()) {
    dispatch(badge, "pointerenter", { pointerType: "mouse" });
    expect(summary.querySelector("small").textContent).toBe(badge.dataset.summary);
    dispatch(badge, "pointerleave");
  }
  dispatch(document, "keydown", { key: "Tab" });
  badges.at(-1).focus();
  expect(summary.querySelector("small").textContent).toBe(badges.at(-1).dataset.summary);
  badges.at(-1).click();
  expect(openedActions).toEqual([{ type: "open", threadId: badges.at(-1).dataset.threadId }]);
});

it("collapses on pointer exit despite mouse-origin focus and handles re-entry", async () => {
  const companion = await mountWindow();
  const panel = document.querySelector(".session-panel");
  const preferenceControl = document.createElement("button");
  document.querySelector(".session-list").append(preferenceControl);
  dispatch(companion, "pointerenter", { pointerType: "mouse" });
  await advance(220);
  expect(panel.hidden).toBe(false);

  preferenceControl.focus();
  expect(document.activeElement).toBe(preferenceControl);
  dispatch(companion, "pointerleave");
  await advance(281);
  expect(panel.hidden).toBe(true);

  dispatch(companion, "pointerenter", { pointerType: "mouse" });
  await advance(220);
  expect(panel.hidden).toBe(false);
  dispatch(companion, "pointerleave");
  await advance(180);
  dispatch(companion, "pointerenter", { pointerType: "mouse" });
  await advance(400);
  expect(panel.hidden).toBe(false);
});

it("keeps the panel open across its contents and while pinned by clicking the pet", async () => {
  const companion = await mountWindow();
  const panel = document.querySelector(".session-panel");
  const pet = document.querySelector(".pet-button");
  dispatch(companion, "pointerenter", { pointerType: "mouse" });
  await advance(220);
  dispatch(document.querySelector(".session-list"), "pointermove", { pointerType: "mouse" });
  await advance(350);
  expect(panel.hidden).toBe(false);

  pet.click();
  dispatch(companion, "pointerleave");
  await advance(350);
  expect(panel.hidden).toBe(false);

  pet.click();
  dispatch(companion, "pointerleave");
  await advance(281);
  expect(panel.hidden).toBe(true);
});

it("removes the floating toolbar and opens preferences from the pet context menu", async () => {
  await mountWindow();
  const panel = document.querySelector(".session-panel");
  expect(document.querySelector(".task-controls")).toBeNull();
  expect(document.querySelector(".preferences-toggle")).toBeNull();
  expect(document.querySelector(".pin")).toBeNull();
  expect(document.querySelector(".open-host")).toBeNull();
  expect(document.querySelector(".ack")).toBeNull();

  dispatch(document.querySelector(".pet-button"), "contextmenu");
  expect(panel.hidden).toBe(false);
  expect(document.querySelector(".window-preferences").hidden).toBe(false);
  document.querySelector(".back").click();
  expect(document.querySelector(".window-preferences").hidden).toBe(true);
});

it("supports keyboard focus and Escape without an automatic reopen", async () => {
  const companion = await mountWindow();
  const panel = document.querySelector(".session-panel");
  document.querySelector(".pet-button").focus();
  dispatch(document, "keydown", { key: "Tab" });
  expect(panel.hidden).toBe(false);

  dispatch(document, "keydown", { key: "Escape" });
  expect(panel.hidden).toBe(true);
  await advance(350);
  expect(panel.hidden).toBe(true);

  dispatch(document, "keydown", { key: "Tab" });
  expect(panel.hidden).toBe(false);
  companion.dispatchEvent(new dom.window.Event("focusout"));
  document.querySelector(".pet-button").blur();
  await Promise.resolve();
  await advance(281);
  expect(panel.hidden).toBe(true);
});

it("collapses after the native window loses focus and clears timers on pagehide", async () => {
  const companion = await mountWindow();
  const panel = document.querySelector(".session-panel");
  dispatch(companion, "pointerenter", { pointerType: "mouse" });
  await advance(220);
  expect(panel.hidden).toBe(false);

  dom.window.dispatchEvent(new dom.window.Event("blur"));
  await advance(281);
  expect(panel.hidden).toBe(true);

  dispatch(companion, "pointerenter", { pointerType: "mouse" });
  dom.window.dispatchEvent(new dom.window.Event("pagehide"));
  await advance(500);
  expect(panel.hidden).toBe(true);
});

it("does not keep delaying collapse while the pointer moves outside the companion", async () => {
  const companion = await mountWindow();
  const panel = document.querySelector(".session-panel");
  dispatch(companion, "pointerenter", { pointerType: "mouse" });
  await advance(220);
  expect(panel.hidden).toBe(false);
  dispatch(companion, "pointerleave");
  for (let elapsed = 0; elapsed < 400; elapsed += 50) {
    dispatch(document.body, "pointermove", { pointerType: "mouse" });
    await advance(50);
  }
  expect(panel.hidden).toBe(true);
});
