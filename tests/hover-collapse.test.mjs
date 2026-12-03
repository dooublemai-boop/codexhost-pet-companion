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

const mountWindow = async (activity = {}, sessionRead = [], settings = {}) => {
  vi.useFakeTimers();
  dom = new JSDOM("<main id='pet'></main>", { url: "http://127.0.0.1/window/" });
  dom.window.codexhostWindow = { clickThroughSupported: false };
  vi.stubGlobal("window", dom.window);
  vi.stubGlobal("document", dom.window.document);
  vi.stubGlobal("navigator", dom.window.navigator);
  vi.stubGlobal("AbortController", dom.window.AbortController);
  dom.window.matchMedia = (query) => ({
    matches: false,
    media: query,
    addEventListener() {},
  });
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  openedActions = [];
  fixtureState = {
    selected: null,
    settings: { size: 192, hoverExpand: true, completionPopup: true, showStatus: true, lockPosition: false, ...settings },
    sessionRead,
    activity: { epoch: "hover-test", revision: 4, running: 1, waiting: 0, sessions: [], notifications: [], ...activity },
  };
  fetchMock = vi.fn(async (resource, options = {}) => {
    if (resource === "state") return Response.json(fixtureState);
    if (resource === "harness?id=codex") return Response.json({ id: "codex", name: "Codex" });
    if (resource === "action") {
      const input = JSON.parse(options.body);
      openedActions.push(input);
      if (input.type === "open" && input.threadId) {
        const markers = new Map(fixtureState.sessionRead);
        markers.delete(input.threadId);
        const existing = markers.get(input.threadId);
        const readThrough = input.readThrough;
        if (readThrough?.epoch === fixtureState.activity.epoch) {
          markers.set(input.threadId, {
            epoch: readThrough.epoch,
            revision: Math.max(
              existing?.epoch === readThrough.epoch ? existing.revision : 0,
              readThrough.revision,
            ),
          });
        }
        fixtureState.sessionRead = [...markers].slice(-256);
        fixtureState.settings.sessionRead = fixtureState.sessionRead;
      }
      if (input.type === "configure")
        fixtureState.settings = { ...fixtureState.settings, ...input.values };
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

it("shows the session title supplied by Host when the floating card opens", async () => {
  const session = {
    threadId: "preview-title",
    title: "从会话预览恢复的名称",
    project: "demo",
    harness: { id: "codex", name: "Codex" },
    state: "running",
    updatedAt: 1,
  };
  const companion = await mountWindow({ sessions: [session] });
  dispatch(companion, "pointerenter", { pointerType: "mouse" });
  await advance(220);

  expect(
    document.querySelector(".session .session-copy strong").textContent,
  ).toBe(session.title);
});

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
  expect(openedActions).toMatchObject([{ type: "open", threadId: "agent-4" }]);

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

it("shows only active or unread parent families and marks opened threads independently", async () => {
  const parent = {
    threadId: "parent", title: "Finished parent", project: "demo", harness: { id: "codex", name: "Codex" },
    state: "completed", updatedAt: 6,
  };
  const child = {
    threadId: "child", parentThreadId: parent.threadId, title: "Finished child", project: "demo",
    harness: { id: "codex", name: "Codex" }, state: "completed", updatedAt: 5,
  };
  const readParent = { ...parent, threadId: "read-parent", title: "Already read" };
  const running = { ...parent, threadId: "running", title: "In progress", state: "running" };
  const waitingParent = { ...parent, threadId: "waiting-parent", title: "Needs attention" };
  const waitingChild = {
    ...child, threadId: "waiting-child", parentThreadId: waitingParent.threadId, state: "waiting",
  };
  const companion = await mountWindow({
    epoch: "hover-test",
    revision: 4,
    running: 1,
    waiting: 1,
    sessions: [parent, child, readParent, running, waitingParent, waitingChild],
    notifications: [
      { threadId: parent.threadId, key: "parent-alert", kind: "failed", revision: 1 },
      { threadId: child.threadId, key: "child-alert", kind: "completed", revision: 2 },
      { threadId: readParent.threadId, key: "read-alert", kind: "completed", revision: 3 },
    ],
  }, [[readParent.threadId, { epoch: "hover-test", revision: 3 }]]);

  dispatch(companion, "pointerenter", { pointerType: "mouse" });
  await advance(220);

  const cards = [...document.querySelectorAll(".session-card")];
  expect(cards.map((card) => card.querySelector(".session strong").textContent))
    .toEqual(["Finished parent", "In progress", "Needs attention"]);
  const parentCard = cards[0];
  expect(parentCard.querySelector(".unread").textContent).toBe("2");

  parentCard.querySelector(".session").click();
  await advance(1500);
  expect(fixtureState.sessionRead).toEqual([
    [readParent.threadId, { epoch: "hover-test", revision: 3 }],
    [parent.threadId, { epoch: "hover-test", revision: 1 }],
  ]);
  expect(parentCard.querySelector(".unread").textContent).toBe("1");
  expect(parentCard.isConnected).toBe(true);

  parentCard.querySelector(".agent-badge").click();
  await advance(1500);
  expect(openedActions.slice(-2)).toMatchObject([
    { type: "open", threadId: parent.threadId, readThrough: { epoch: "hover-test", revision: 1 } },
    { type: "open", threadId: child.threadId, readThrough: { epoch: "hover-test", revision: 2 } },
  ]);
  expect(document.querySelectorAll(".session-card")).toHaveLength(2);
  expect(parentCard.isConnected).toBe(false);

  fixtureState.activity.notifications.push({
    threadId: parent.threadId, key: "later-parent-alert", kind: "failed", revision: 5,
  });
  fixtureState.activity.revision = 5;
  await advance(1500);
  expect(document.querySelectorAll(".session-card")).toHaveLength(3);
  expect(document.querySelector(".session-card .session strong").textContent).toBe("Finished parent");

  fixtureState.activity.sessions = [
    { ...running, state: "completed" },
    { ...waitingParent, state: "completed" },
    { ...waitingChild, state: "completed" },
  ];
  fixtureState.activity.notifications = [];
  fixtureState.activity.running = 0;
  fixtureState.activity.waiting = 0;
  fixtureState.activity.revision = 6;
  await advance(1500);
  expect(document.querySelectorAll(".session-card")).toHaveLength(0);
  expect(document.querySelector(".empty").hidden).toBe(false);
});

it("shows an independent completion toast without expanding the task panel", async () => {
  const parent = {
    threadId: "completion-parent", title: "Finish the pet preview", project: "extensions",
    harness: { id: "codex", name: "Codex" }, state: "running", updatedAt: 4,
  };
  const child = {
    threadId: "completion-child", parentThreadId: parent.threadId, title: "Capture the preview",
    project: "extensions", harness: { id: "codex", name: "Codex" }, state: "running", updatedAt: 3,
  };
  await mountWindow({ sessions: [parent, child] });
  const panel = document.querySelector(".session-panel");
  expect(panel.hidden).toBe(true);

  fixtureState.activity = {
    ...fixtureState.activity,
    revision: 5,
    running: 0,
    sessions: [parent, { ...child, state: "completed", updatedAt: 5 }],
    notifications: [{ threadId: child.threadId, key: "completion", kind: "completed", revision: 5 }],
  };
  await advance(1500);

  const toast = document.querySelector(".completion-toast");
  expect(panel.hidden).toBe(true);
  expect(toast.hidden).toBe(false);
  expect(toast.querySelectorAll(".completion-toast-card")).toHaveLength(1);
  expect(toast.querySelector(".completion-toast-card").dataset.threadId).toBe(child.threadId);
  expect(toast.querySelector(".completion-name").textContent).toBe(child.title);
  expect(toast.querySelector(".completion-agent").textContent).toBe("Codex");
  await advance(4800);
  expect(toast.querySelector(".completion-toast-card").classList.contains("is-exiting")).toBe(true);
  await advance(501);
  expect(toast.hidden).toBe(true);
});

it("honors the completion popup preference and lets the user open or dismiss the toast", async () => {
  const session = {
    threadId: "completion-interaction", title: "Complete this task", project: "extensions",
    harness: { id: "codex", name: "Codex" }, state: "running", updatedAt: 4,
  };
  await mountWindow({ sessions: [session] }, [], { completionPopup: false });
  const panel = document.querySelector(".session-panel");
  dispatch(document.querySelector(".pet-button"), "contextmenu");
  expect(document.querySelector(".completion-popup").checked).toBe(false);

  document.querySelector(".completion-popup").checked = true;
  dispatch(document.querySelector(".completion-popup"), "change", { target: document.querySelector(".completion-popup") });
  await Promise.resolve();
  expect(openedActions.at(-1)).toMatchObject({ type: "configure", values: { completionPopup: true } });

  document.querySelector(".back").click();
  document.querySelector(".pet-button").click();
  fixtureState.settings.completionPopup = true;
  fixtureState.activity = {
    ...fixtureState.activity,
    revision: 5,
    running: 0,
    sessions: [{ ...session, state: "completed", updatedAt: 5 }],
    notifications: [{ threadId: session.threadId, key: "completion", kind: "completed", revision: 5 }],
  };
  await advance(1500);
  expect(panel.hidden).toBe(true);
  const toast = document.querySelector(".completion-toast");
  expect(toast.hidden).toBe(false);
  expect(toast.querySelectorAll(".completion-toast-card")).toHaveLength(1);
  document.querySelector(".completion-open").click();
  await Promise.resolve();
  expect(openedActions.at(-1)).toMatchObject({ type: "open", threadId: session.threadId });
  await advance(501);
  expect(toast.hidden).toBe(true);

  fixtureState.activity.revision = 6;
  fixtureState.activity.notifications.push({
    threadId: session.threadId, key: "completion-again", kind: "completed", revision: 6,
  });
  await advance(1500);
  expect(toast.hidden).toBe(false);
  document.querySelector(".completion-dismiss").click();
  await advance(481);
  expect(toast.hidden).toBe(true);
});

it("stacks separate completion cards in arrival order and keeps each session clickable", async () => {
  const first = {
    threadId: "stack-completion-first", title: "First finished task", project: "extensions",
    harness: { id: "codex", name: "Codex" }, state: "running", updatedAt: 4,
  };
  const second = {
    threadId: "stack-completion-second", title: "Second finished task", project: "extensions",
    harness: { id: "codex", name: "Codex" }, state: "running", updatedAt: 3,
  };
  await mountWindow({ sessions: [first, second] });
  fixtureState.activity = {
    ...fixtureState.activity,
    revision: 6,
    running: 0,
    sessions: [
      { ...first, state: "completed", updatedAt: 5 },
      { ...second, state: "completed", updatedAt: 6 },
    ],
    notifications: [
      { threadId: first.threadId, key: "first-completion", kind: "completed", revision: 5 },
      { threadId: second.threadId, key: "second-completion", kind: "completed", revision: 6 },
    ],
  };
  await advance(1500);

  const cards = [...document.querySelectorAll(".completion-toast-card")];
  expect(cards).toHaveLength(2);
  expect(cards.map((card) => card.dataset.threadId))
    .toEqual([second.threadId, first.threadId]);
  expect(cards.map((card) => card.dataset.depth)).toEqual(["0", "1"]);
  cards[1].querySelector(".completion-open").click();
  await Promise.resolve();
  expect(openedActions.at(-1)).toMatchObject({ type: "open", threadId: first.threadId });
  await advance(261);
  expect(document.querySelectorAll(".completion-toast-card")).toHaveLength(1);
  expect(document.querySelector(".completion-toast").hidden).toBe(false);
});

it("limits overlapping completion notifications to the newest three cards", async () => {
  const sessions = Array.from({ length: 4 }, (_, index) => ({
    threadId: `stack-limit-${index + 1}`,
    title: `Completed task ${index + 1}`,
    project: "extensions",
    harness: { id: "codex", name: "Codex" },
    state: "completed",
    updatedAt: index + 5,
  }));
  await mountWindow({ sessions });
  fixtureState.activity = {
    ...fixtureState.activity,
    revision: 8,
    running: 0,
    sessions,
    notifications: sessions.map((session, index) => ({
      threadId: session.threadId,
      key: `stack-completion-${index + 1}`,
      kind: "completed",
      revision: index + 5,
    })),
  };
  await advance(1500);

  const cards = [...document.querySelectorAll(".completion-toast-card")];
  expect(cards).toHaveLength(3);
  expect(cards.map((card) => card.dataset.threadId))
    .toEqual(["stack-limit-4", "stack-limit-3", "stack-limit-2"]);
  expect(cards.map((card) => card.dataset.depth)).toEqual(["0", "1", "2"]);
});

it("keeps the completion toast hidden when its popup preference is disabled", async () => {
  const session = {
    threadId: "completion-disabled", title: "Quiet completion", project: "extensions",
    harness: { id: "codex", name: "Codex" }, state: "running", updatedAt: 4,
  };
  await mountWindow({ sessions: [session] }, [], { completionPopup: false });
  fixtureState.activity = {
    ...fixtureState.activity,
    revision: 5,
    running: 0,
    sessions: [{ ...session, state: "completed", updatedAt: 5 }],
    notifications: [{ threadId: session.threadId, key: "completion", kind: "completed", revision: 5 }],
  };
  await advance(1500);

  expect(document.querySelector(".session-panel").hidden).toBe(true);
  expect(document.querySelector(".completion-toast").hidden).toBe(true);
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
  expect(openedActions).toMatchObject([{ type: "open", threadId: badges.at(-1).dataset.threadId }]);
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

it("keeps the completion toast below the pet with comfortable spacing", async () => {
  const session = {
    threadId: "toast-position", title: "Position the completion toast", project: "extensions",
    harness: { id: "codex", name: "Codex" }, state: "running", updatedAt: 4,
  };
  await mountWindow({ sessions: [session] });
  const toast = document.querySelector(".completion-toast");
  const pet = document.querySelector(".pet-button");
  pet.getBoundingClientRect = () => ({ left: 480, right: 640, top: 220, bottom: 410, width: 160, height: 190 });
  toast.getBoundingClientRect = () => ({ left: 0, right: 196, top: 0, bottom: 70, width: 196, height: 70 });
  fixtureState.activity = {
    ...fixtureState.activity,
    revision: 5,
    sessions: [{ ...session, state: "completed", updatedAt: 5 }],
    notifications: [{ threadId: session.threadId, key: "completed", kind: "completed", revision: 5 }],
  };
  await advance(1500);

  expect(Number.parseFloat(toast.style.left)).toBe(462);
  expect(Number.parseFloat(toast.style.top)).toBe(432);
});

it("shows a passive Chinese working bubble with a live running count", async () => {
  const session = {
    threadId: "working-bubble", title: "Active preview task", project: "extensions",
    harness: { id: "codex", name: "Codex" }, state: "running", updatedAt: 4,
  };
  await mountWindow({ running: 2, waiting: 1, sessions: [session] });

  const status = document.querySelector(".status");
  expect(status.tagName).toBe("DIV");
  expect(status.getAttribute("role")).toBe("status");
  expect(status.getAttribute("aria-live")).toBe("polite");
  expect(status.dataset.state).toBe("waiting");
  expect(status.querySelector("strong").textContent).toBe("需要你来看看");
  expect(status.dataset.running).toBe("false");
  expect(status.querySelector("span").textContent).toBe("2 个任务运行中 · 1 个待处理");

  dispatch(document.querySelector(".companion"), "pointerenter", { pointerType: "mouse" });
  dispatch(status, "pointerenter", { pointerType: "mouse" });
  await advance(260);
  expect(document.querySelector(".session-panel").hidden).toBe(true);
  status.click();
  await advance(50);
  expect(document.querySelector(".session-panel").hidden).toBe(true);
  expect(openedActions).toEqual([]);

  fixtureState.activity.running = 1;
  await advance(1500);
  expect(status.querySelector("span").textContent).toBe("1 个任务运行中 · 1 个待处理");
  fixtureState.activity.waiting = 0;
  await advance(1500);
  expect(status.dataset.state).toBe("working");
  expect(status.querySelector("strong").textContent).toBe("正在努力");
  expect(status.dataset.running).toBe("true");
  expect(status.querySelector("span").textContent).toBe("1 个任务运行中");
});

it("positions stacked completion notifications below the pet", async () => {
  const sessions = Array.from({ length: 2 }, (_, index) => ({
    threadId: `below-pet-${index + 1}`, title: `Completed task ${index + 1}`, project: "extensions",
    harness: { id: "codex", name: "Codex" }, state: "running", updatedAt: index + 4,
  }));
  await mountWindow({ sessions });
  const pet = document.querySelector(".pet-button");
  pet.getBoundingClientRect = () => ({ left: 480, right: 640, top: 180, bottom: 360, width: 160, height: 180 });
  const toast = document.querySelector(".completion-toast");
  toast.getBoundingClientRect = () => ({ left: 0, right: 196, top: 0, bottom: 70, width: 196, height: 70 });

  fixtureState.activity = {
    ...fixtureState.activity,
    revision: 6,
    running: 0,
    sessions: sessions.map((session) => ({ ...session, state: "completed", updatedAt: 6 })),
    notifications: sessions.map((session, index) => ({
      threadId: session.threadId, key: `below-pet-${index + 1}`, kind: "completed", revision: 5 + index,
    })),
  };
  await advance(1500);

  expect(Number.parseFloat(toast.style.left)).toBe(462);
  expect(Number.parseFloat(toast.style.top)).toBe(382);
  expect(toast.querySelectorAll(".completion-toast-card")).toHaveLength(2);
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
