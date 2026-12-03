import { createSprite, petState } from "../shared/sprite.mjs";
import { translate } from "./strings.mjs";
import { createHarnessIcons } from "./harness-icons.mjs";
import { createSizeSlider } from "../shared/size-slider.mjs";
import { groupSessionFamilies } from "../shared/session-families.mjs";
import { parseSessionReadMarkers, sessionReadThrough, visibleSessionFamilies } from "../shared/session-visibility.mjs";
import { createCompletionEvents, createResultEvents, mergeResults } from "../shared/result-events.mjs";

const root = document.querySelector("#pet");
const clickThroughSupported = window.codexhostWindow?.clickThroughSupported !== false;
document.documentElement.dataset.clickThrough = String(clickThroughSupported);
const locale = navigator.language;
const message = (key, values) => translate(locale, key, values);
document.documentElement.lang = locale;
root.innerHTML = `<div class="companion">
  <section class="session-panel" id="overview" aria-label="Task cards" hidden>
    <div class="tasks-view">
      <div class="session-list" aria-label="Recent sessions"></div>
    </div>
    <div class="window-preferences" id="window-preferences" hidden><p class="preference-intro" data-label="preferencesHint"></p><div class="preference-fields"><label class="size-setting"><span data-label="size"></span><output class="size-value"></output><input class="size" type="range" min="120" max="260" step="4"></label><label><span><strong data-label="hover"></strong><small data-label="hoverHint"></small></span><input class="hover-expand" type="checkbox" role="switch"></label><label><span><strong data-label="completionPopup"></strong><small data-label="completionPopupHint"></small></span><input class="completion-popup" type="checkbox" role="switch"></label><label><span><strong data-label="bubble"></strong><small data-label="bubbleHint"></small></span><input class="show-status" type="checkbox" role="switch"></label><label><span><strong data-label="lock"></strong><small data-label="lockHint"></small></span><input class="lock-position" type="checkbox" role="switch"></label></div><button class="back secondary" data-label="back"></button><button class="hide quiet" data-label="hide"></button></div>
    <p class="feedback" role="status" hidden></p>
  </section>
  <div class="pet-stage"><button class="pet-button" aria-controls="overview" aria-expanded="false"><canvas aria-hidden="true"></canvas></button>
  <div class="status" role="status" aria-live="polite"><strong></strong><span></span></div></div>
</div>
<aside class="completion-toast" aria-label="Completed tasks" aria-live="polite" hidden><div class="completion-toast-stack"></div></aside>
<template id="completion-toast-template"><article class="completion-toast-card"><button class="completion-open" type="button"><span class="completion-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="m5 12.5 4.5 4.5L19 7.5" pathLength="1" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span class="completion-copy"><strong class="completion-name"></strong><small class="completion-context"><span data-label="taskComplete"></span><span class="completion-agent"></span></small></span></button><button class="completion-dismiss" type="button" aria-label="Dismiss">×</button></article></template>
<div class="agent-summary" aria-hidden="true" hidden><strong></strong><small></small></div>`;
const query = (selector) => root.querySelector(selector);
for (const node of root.querySelectorAll("[data-label]"))
  node.textContent = message(node.dataset.label);
query(".session-list").setAttribute("aria-label", message("sessions"));
query(".hide").title = message("hideHint");
query(".status").setAttribute("aria-label", translate("zh-CN", "statusBubble"));
for (const node of query("#completion-toast-template").content.querySelectorAll("[data-label]"))
  node.textContent = message(node.dataset.label);
query("#completion-toast-template").content
  .querySelector(".completion-dismiss").setAttribute("aria-label", message("dismissCompletion"));
query(".size").setAttribute("aria-label", message("size"));
query(".session-list").title = message("more");
query(".hide").setAttribute("aria-label", message("hide"));
const controller = new AbortController();
const signal = controller.signal;
const renderHarnessIcon = createHarnessIcons(signal, message("unknownAgent"));
const on = (selector, type, listener) =>
  query(selector).addEventListener(type, listener, { signal });
let sprite, identity, snapshot, refreshing, poll, hoverTimer, leaveTimer, feedbackTimer, dragStart;
let completionToastFrame;
const completionToastTimers = new Map();
const completionToastExitTimers = new Map();
const completionToasts = new Map();
let sessionReadMarkers = new Map();
const resultEvents = createResultEvents();
const completionEvents = createCompletionEvents();
let resultPet, pendingResult;
const agentBadges = new Map();
const agentSummary = query(".agent-summary");
const sessionList = query(".session-list");
let hoveredAgent, focusedAgent;
let stopped = false,
  expanded = false,
  pinned = false,
  suppressed = false,
  pointerInside = false,
  petHovered = false,
  keyboardFocus = false,
  keyboardNavigation = false;
const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)") ?? { matches: false, addEventListener() {} };
const updateSpriteState = () => {
  if (!sprite) return;
  sprite.setState(petState(snapshot?.activity).status, {
    running: snapshot?.activity?.running ?? 0,
    hover: petHovered,
    ...(pendingResult ? { result: pendingResult } : {}),
  });
  pendingResult = undefined;
};
const hoverPet = (value) => {
  if (petHovered === value) return;
  petHovered = value;
  updateSpriteState();
};
on(".pet-button", "pointerenter", (event) => {
  if (event.pointerType === "mouse") hoverPet(true);
});
on(".pet-button", "pointerleave", () => hoverPet(false));
on(".pet-button", "pointercancel", () => hoverPet(false));
const rows = new Map();
const updateAgentStack = (card, activeBadge) => {
  const strip = card.querySelector(".agent-strip");
  const badges = [...strip.children];
  const count = badges.length;
  const style = window.getComputedStyle(strip);
  const stripWidth = strip.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
  const availableWidth = stripWidth;
  const overlap = count > 1
    ? Math.max(0, Math.min(13, 28 - (availableWidth - 28) / (count - 1)))
    : 0;
  strip.style.setProperty("--agent-overlap", `${overlap}px`);
  if (activeBadge?.closest(".agent-strip") === strip)
    activeBadge.style.zIndex = String(count + 1);
  else
    for (const [index, badge] of badges.entries()) badge.style.zIndex = String(index + 1);
};
const cancelCollapse = () => {
  clearTimeout(leaveTimer);
  leaveTimer = undefined;
};
const updateAgentSummary = () => {
  const badge = keyboardNavigation && focusedAgent?.isConnected
    ? focusedAgent
    : hoveredAgent?.isConnected
      ? hoveredAgent
      : focusedAgent;
  if (!expanded || !badge?.isConnected || query(".tasks-view").hidden) {
    agentSummary.hidden = true;
    return;
  }
  agentSummary.dataset.threadId = badge.dataset.threadId;
  const anchor = badge.getBoundingClientRect();
  const listBounds = sessionList.getBoundingClientRect();
  if (anchor.bottom <= listBounds.top || anchor.top >= listBounds.bottom) {
    agentSummary.hidden = true;
    return;
  }
  const card = badge.closest(".session-card").getBoundingClientRect();
  const stage = query(".pet-stage").getBoundingClientRect();
  agentSummary.querySelector("strong").textContent = badge.dataset.agentName;
  agentSummary.querySelector("small").textContent = badge.dataset.summary;
  agentSummary.title = badge.getAttribute("aria-label");
  agentSummary.hidden = false;
  const { width, height } = agentSummary.getBoundingClientRect();
  const gap = 8;
  let left = card.width >= width
    ? Math.max(card.left, Math.min(anchor.left, card.right - width))
    : anchor.left;
  let top = card.top - height - gap;
  if (top < gap) {
    if (card.bottom + height + 2 * gap <= window.innerHeight) top = card.bottom + gap;
    else {
      top = Math.max(gap, stage.top + (stage.height - height) / 2);
      const sides = [
        { left: card.right + gap, available: window.innerWidth - card.right - 2 * gap },
        { left: card.left - width - gap, available: card.left - 2 * gap },
      ];
      const side = sides.find(
        (candidate) =>
          candidate.available >= width &&
          candidate.left + width <= stage.right + gap &&
          (candidate.left >= stage.right || candidate.left + width <= stage.left),
      );
      if (side) left = side.left;
    }
  }
  agentSummary.style.left = `${Math.max(gap, Math.min(left, window.innerWidth - width - gap))}px`;
  agentSummary.style.top = `${Math.max(gap, Math.min(top, window.innerHeight - height - gap))}px`;
};
const updateHitRegions = () => {
  if (!clickThroughSupported) return;
  const regions = [...root.querySelectorAll(".pet-button, .window-preferences, .feedback")]
    .map((node) => node.getBoundingClientRect())
    .filter((rect) => rect.width > 0 && rect.height > 0)
    .map(({ x, y, width, height }) => ({ x: Math.max(0, x), y: Math.max(0, y), width, height }));
  const notificationRegions = [];
  for (const card of query(".completion-toast-stack").children) {
    const { x, y, width, height } = card.getBoundingClientRect();
    if (!width || !height) continue;
    notificationRegions.push({ x: Math.max(0, x), y: Math.max(0, y), width, height: card.dataset.depth === "0" ? height : 12 });
  }
  regions.push(...notificationRegions);
  if (!query(".session-panel").hidden) {
    const listBounds = sessionList.getBoundingClientRect();
    const sessionRegionLimit = Math.max(0, 16 - regions.length);
    let sessionRegionCount = 0;
    for (const card of sessionList.querySelectorAll(".session-card")) {
      if (sessionRegionCount >= sessionRegionLimit) break;
      const { x, y, width, height } = card.getBoundingClientRect();
      const left = Math.max(0, listBounds.left, x);
      const top = Math.max(0, listBounds.top, y);
      const right = Math.min(window.innerWidth, listBounds.right, x + width);
      const bottom = Math.min(window.innerHeight, listBounds.bottom, y + height);
      if (right <= left || bottom <= top) continue;
      regions.push({ x: left, y: top, width: right - left, height: bottom - top });
      sessionRegionCount += 1;
    }
  }
  void window.codexhostWindow?.setHitRegions(regions).then((supported) => {
    if (!supported) document.documentElement.dataset.clickThrough = "false";
  }).catch(() => undefined);
};
const layoutChanged = () => {
  updateAgentSummary();
  for (const card of rows.values()) updateAgentStack(card);
  positionCompletionToast();
  if (completionToastFrame === undefined) updateHitRegions();
};
const resize = new ResizeObserver(layoutChanged);
resize.observe(query(".companion"));
resize.observe(query(".session-panel"));
resize.observe(sessionList);
resize.observe(query(".completion-toast"));
on(".session-list", "scroll", layoutChanged);
window.addEventListener("resize", layoutChanged, { signal });
const positionCompletionToast = () => {
  const toast = query(".completion-toast");
  if (toast.hidden) return;
  const pet = query(".pet-button").getBoundingClientRect();
  const toastBounds = toast.getBoundingClientRect();
  if (!pet.width || !toastBounds.width) return;
  const centeredLeft = pet.left + (pet.width - toastBounds.width) / 2;
  const stackedRightOffset = Math.min(
    Math.max(0, query(".completion-toast-stack").childElementCount - 1), 2,
  ) * 5;
  const rightLimit = Math.max(12, window.innerWidth - toastBounds.width - 12 - stackedRightOffset);
  const left = Math.max(12, Math.min(centeredLeft, rightLimit));
  const top = Math.max(12, Math.min(
    pet.bottom + 22,
    window.innerHeight - toastBounds.height - 12,
  ));
  toast.style.left = `${left}px`;
  toast.style.top = `${top}px`;
};
const trackCompletionToastHitRegion = (startDelay = 0) => {
  if (!clickThroughSupported) return;
  clearTimeout(completionToastFrame);
  completionToastFrame = undefined;
  const stopAt = Date.now() + startDelay + 1_150;
  const update = () => {
    completionToastFrame = undefined;
    if (stopped || !completionToasts.size) return;
    updateHitRegions();
    if (Date.now() < stopAt)
      completionToastFrame = setTimeout(update, 40);
  };
  completionToastFrame = setTimeout(update, startDelay);
};
const dismissCompletionToast = (key) => {
  const card = completionToasts.get(key);
  if (!card) return;
  clearTimeout(completionToastTimers.get(key));
  completionToastTimers.delete(key);
  clearTimeout(completionToastExitTimers.get(key));
  const finishDismiss = () => {
    completionToastExitTimers.delete(key);
    completionToasts.delete(key);
    card.remove();
    updateCompletionToastDepths();
    if (completionToasts.size === 0) {
      const toast = query(".completion-toast");
      toast.hidden = true;
      toast.classList.remove("is-visible");
      updateHitRegions();
    }
  };
  if (reducedMotion.matches) {
    finishDismiss();
    return;
  }
  card.classList.remove("is-entering");
  card.classList.add("is-exiting");
  completionToastExitTimers.set(key, setTimeout(finishDismiss, 260));
  trackCompletionToastHitRegion(260);
  updateHitRegions();
};
const updateCompletionToastDepths = () => {
  const cards = [...query(".completion-toast-stack").children];
  cards.forEach((card, index) => {
    card.dataset.depth = String(index);
    if (card.classList.contains("is-entering")) card.style.zIndex = "5";
    else card.style.removeProperty("z-index");
    card.style.setProperty("--completion-shift", `${Math.min(index, 2) * 5}px`);
    card.style.setProperty("--completion-offset", `${-8 * index}px`);
    card.style.setProperty("--completion-arrival-delay", `${Math.min(index * 80, 160)}ms`);
  });
  query(".completion-toast").setAttribute("aria-label", message("completedTaskCount", { count: cards.length }));
  positionCompletionToast();
  updateHitRegions();
};
on(".completion-toast-stack", "animationend", (event) => {
  if (event.target.matches(".completion-toast-card") && event.animationName === "completion-toast-card-arrive") {
    event.target.classList.remove("is-entering");
    event.target.style.removeProperty("z-index");
    trackCompletionToastHitRegion();
  }
});
reducedMotion.addEventListener?.("change", ({ matches }) => {
  if (!matches) return;
  clearTimeout(completionToastFrame);
  completionToastFrame = undefined;
  for (const card of completionToasts.values()) {
    card.classList.remove("is-entering", "is-exiting");
    card.dataset.immediate = "true";
  }
  updateCompletionToastDepths();
}, { signal });
const showCompletionToast = (session, result) => {
  const key = JSON.stringify([result.epoch, result.threadId, result.key, result.revision]);
  if (completionToasts.has(key)) return;
  while (completionToasts.size >= 3) {
    const oldest = completionToasts.keys().next().value;
    if (!oldest) break;
    const card = completionToasts.get(oldest);
    completionToasts.delete(oldest);
    clearTimeout(completionToastTimers.get(oldest));
    completionToastTimers.delete(oldest);
    clearTimeout(completionToastExitTimers.get(oldest));
    completionToastExitTimers.delete(oldest);
    card?.remove();
  }
  const toast = query(".completion-toast");
  const card = query("#completion-toast-template").content.firstElementChild.cloneNode(true);
  const sessionName = session.title || message("untitled");
  card.dataset.threadId = session.threadId;
  card.querySelector(".completion-name").textContent = sessionName;
  card.querySelector(".completion-agent").textContent = session.harness?.name || message("unknownAgent");
  card.querySelector(".completion-open").setAttribute(
    "aria-label",
    `${message("taskComplete")} · ${sessionName} · ${session.harness?.name || message("unknownAgent")}`,
  );
  const wasHidden = toast.hidden;
  const depth = query(".completion-toast-stack").childElementCount;
  completionToasts.set(key, card);
  completionToastTimers.set(key, setTimeout(() => dismissCompletionToast(key), 4800));
  toast.hidden = false;
  query(".completion-toast-stack").prepend(card);
  updateCompletionToastDepths();
  positionCompletionToast();
  resize.observe(card);
  if (reducedMotion.matches) card.dataset.immediate = "true";
  else {
    void card.offsetWidth;
    card.classList.add("is-entering");
  }
  if (wasHidden) {
    toast.classList.remove("is-visible");
    void toast.offsetWidth;
    toast.classList.add("is-visible");
  }
  trackCompletionToastHitRegion(wasHidden ? 0 : Math.min(depth * 80, 160));
  updateHitRegions();
};
const expand = (value) => {
  expanded = value;
  query(".session-panel").hidden = !value;
  for (const node of root.querySelectorAll("[aria-controls='overview']"))
    node.setAttribute("aria-expanded", String(value));
  root.dataset.expanded = String(value);
  if (!value) agentSummary.hidden = true;
  layoutChanged();
};
const toggle = () => {
  if (expanded && pinned) {
    close();
    return;
  }
  suppressed = false;
  clearTimeout(hoverTimer);
  cancelCollapse();
  pinned = true;
  expand(true);
};
const scheduleCollapse = () => {
  clearTimeout(hoverTimer);
  if (stopped || leaveTimer) return;
  leaveTimer = setTimeout(() => {
    leaveTimer = undefined;
    if (!pinned && !pointerInside && !keyboardFocus) expand(false);
  }, 280);
};
const close = () => {
  clearTimeout(hoverTimer);
  cancelCollapse();
  keyboardFocus = false;
  keyboardNavigation = false;
  suppressed = true;
  pinned = false;
  preferences(false);
  query(".pet-button").focus({ preventScroll: true });
  expand(false);
  suppressed = pointerInside;
};
on(".companion", "pointerenter", (event) => {
  if (event.pointerType !== "mouse") return;
  if (event.target.closest(".status")) {
    clearTimeout(hoverTimer);
    hoverTimer = undefined;
    return;
  }
  pointerInside = true;
  cancelCollapse();
  if (suppressed || snapshot?.settings.hoverExpand === false) return;
  clearTimeout(hoverTimer);
  hoverTimer = setTimeout(() => {
    if (pointerInside && !suppressed && snapshot?.settings.hoverExpand !== false) expand(true);
  }, 220);
});
const pointerLeft = () => {
  pointerInside = false;
  hoverPet(false);
  hoveredAgent = undefined;
  layoutChanged();
  suppressed = false;
  scheduleCollapse();
};
on(".companion", "pointerleave", pointerLeft);
on(".companion", "pointercancel", pointerLeft);
document.addEventListener("pointerout", (event) => {
  if (event.relatedTarget === null && event.pointerType === "mouse") pointerLeft();
}, { signal });
const pointerInput = (event) => {
  keyboardNavigation = false;
  keyboardFocus = false;
  focusedAgent = undefined;
  pointerInside = query(".companion").contains(event.target) && !event.target.closest?.(".status");
  const pointerBadge = event.pointerType === "mouse" ? event.target.closest?.(".agent-badge") : null;
  if (hoveredAgent && hoveredAgent !== pointerBadge) {
    hoveredAgent = undefined;
  }
  if (pointerBadge) {
    hoveredAgent = pointerBadge;
    updateAgentStack(pointerBadge.closest(".session-card"), hoveredAgent, focusedAgent);
  } else if (hoveredAgent) {
    hoveredAgent = undefined;
  }
  if (event.pointerType === "mouse")
    hoverPet(query(".pet-button").contains(event.target) && !dragStart?.dragged);
  if (pointerInside) cancelCollapse();
  else scheduleCollapse();
  layoutChanged();
};
document.addEventListener("pointerdown", pointerInput, { signal, capture: true });
document.addEventListener("pointermove", pointerInput, { signal, capture: true });
document.addEventListener("keydown", (event) => {
  if (event.key !== "Tab") return;
  keyboardNavigation = true;
  suppressed = false;
  if (query(".companion").contains(document.activeElement)) {
    keyboardFocus = true;
    clearTimeout(hoverTimer);
    cancelCollapse();
    expand(true);
  }
}, { signal });
window.addEventListener("blur", () => {
  keyboardNavigation = false;
  keyboardFocus = false;
  focusedAgent = undefined;
  pointerLeft();
}, { signal });
on(".companion", "focusin", () => {
  if (!suppressed && keyboardNavigation) {
    keyboardFocus = true;
    cancelCollapse();
    expand(true);
  }
});
on(".companion", "focusout", () => {
  queueMicrotask(() => {
    if (stopped) return;
    if (!query(".companion").contains(document.activeElement)) keyboardFocus = false;
    if (!pointerInside && !keyboardFocus) scheduleCollapse();
  });
});
const preferences = (visible) => {
  query(".window-preferences").hidden = !visible;
  query(".tasks-view").hidden = visible;
  layoutChanged();
};
on(".back", "click", () => {
  preferences(false);
  query(".pet-button").focus({ preventScroll: true });
});
on(".pet-button", "contextmenu", (event) => {
  event.preventDefault();
  suppressed = false;
  clearTimeout(hoverTimer);
  cancelCollapse();
  pinned = true;
  expand(true);
  preferences(true);
});
on(".pet-button", "pointerdown", (event) => {
  if (event.button !== 0) return;
  event.preventDefault();
  dragStart = { x: event.clientX, y: event.clientY, dragged: false };
  query(".pet-button").setPointerCapture(event.pointerId);
});
on(".pet-button", "pointermove", (event) => {
  if (!dragStart || dragStart.dragged || snapshot?.settings.lockPosition) return;
  if (Math.hypot(event.clientX - dragStart.x, event.clientY - dragStart.y) < 6) return;
  dragStart.dragged = true;
  hoverPet(false);
  suppressed = true;
  clearTimeout(hoverTimer);
  pinned = false;
  expand(false);
  if (query(".pet-button").hasPointerCapture(event.pointerId))
    query(".pet-button").releasePointerCapture(event.pointerId);
  void window.codexhostWindow?.startDragging().catch(() => undefined);
});
on(".pet-button", "pointerup", () => {
  if (dragStart && !dragStart.dragged) toggle();
  dragStart = undefined;
});
on(".pet-button", "pointercancel", () => {
  dragStart = undefined;
});
on(".pet-button", "click", (event) => {
  if (event.detail === 0) toggle();
});
document.addEventListener(
  "keydown",
  (event) => {
    if (event.key === "Escape" && expanded) {
      event.preventDefault();
      close();
    }
  },
  { signal },
);
const feedback = (key) => {
  clearTimeout(feedbackTimer);
  query(".feedback").textContent = message(key);
  query(".feedback").hidden = false;
  feedbackTimer = setTimeout(() => {
    query(".feedback").hidden = true;
  }, 3500);
};
const action = async (input) => {
  try {
    const response = await fetch("action", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        input.type === "open" && input.threadId && snapshot?.activity
          ? { ...input, readThrough: sessionReadThrough(snapshot.activity, input.threadId) }
          : input,
      ),
      signal,
    });
    if (!response.ok) throw new Error("Action failed");
    if (input.type === "open") feedback("opened");
    else if (input.type === "acknowledge") feedback("read");
    await refresh();
  } catch {
    if (!stopped) feedback("failed");
  }
};
const configure = (values) => action({ type: "configure", values });
const sizeAction = async (input) => {
  const response = await fetch("action", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
    keepalive: input.type === "preview-size" && input.size === null,
  });
  if (!response.ok) throw new Error("Size update failed");
  return response.json();
};
const sizeSlider = createSizeSlider({
  input: query(".size"),
  output: query(".size-value"),
  signal,
  preview: (input) => sizeAction({ type: "preview-size", ...input }),
  commit: (size, sizeRequest) =>
    sizeAction({ type: "configure", values: { size }, sizeRequest }),
  render: (size) => {
    root.style.setProperty("--pet-size", `${size}px`);
    updateHitRegions();
  },
  onError: () => {
    if (!stopped) feedback("failed");
  },
});
const sizeEvents = typeof EventSource === "function" ? new EventSource("events") : null;
if (sizeEvents) {
  sizeEvents.onmessage = (event) => {
    try {
      const update = JSON.parse(event.data);
      if (update.type === "size") sizeSlider.accept(update);
    } catch {
      return;
    }
  };
  sizeEvents.onopen = () => void refresh();
}
on(".hide", "click", () => void action({ type: "hide" }));
on(".completion-toast", "click", (event) => {
  const card = event.target.closest(".completion-toast-card");
  if (!card || !query(".completion-toast").contains(card)) return;
  const key = [...completionToasts].find(([, item]) => item === card)?.[0];
  if (key === undefined) return;
  if (event.target.closest(".completion-dismiss")) {
    dismissCompletionToast(key);
    return;
  }
  if (!event.target.closest(".completion-open")) return;
  const session = snapshot?.activity.sessions?.find((item) => item.threadId === card.dataset.threadId);
  if (session) void action({ type: "open", threadId: session.threadId });
  dismissCompletionToast(key);
});
for (const [selector, key] of [
  [".hover-expand", "hoverExpand"],
  [".completion-popup", "completionPopup"],
  [".show-status", "showStatus"],
  [".lock-position", "lockPosition"],
])
  on(selector, "change", (event) => void configure({ [key]: event.target.checked }));

const renderSessions = (activity) => {
  const list = sessionList;
  const families = visibleSessionFamilies(
    groupSessionFamilies(activity.sessions ?? []),
    activity,
    sessionReadMarkers,
  );
  const activeBadge = document.activeElement?.closest(".agent-badge");
  const ids = new Set(families.map(({ session }) => session.threadId));
  const agentIds = new Set(families.flatMap(({ agents }) => agents.map((agent) => agent.threadId)));
  for (const [id, row] of rows)
    if (!ids.has(id)) {
      row.remove();
      rows.delete(id);
    }
  for (const [id, badge] of agentBadges)
    if (!agentIds.has(id)) {
      badge.remove();
      agentBadges.delete(id);
    }
  if (focusedAgent && !agentIds.has(focusedAgent.dataset.threadId)) focusedAgent = undefined;
  if (!families.length) {
    hoveredAgent = undefined;
    focusedAgent = undefined;
    agentSummary.hidden = true;
    if (!list.querySelector(".empty")) {
      const empty = document.createElement("div");
      empty.className = "empty";
      const title = document.createElement("strong");
      title.textContent = message("empty");
      const hint = document.createElement("p");
      hint.textContent = message("emptyHint");
      empty.append(title, hint);
      list.append(empty);
    }
    return;
  }
  list.querySelector(".empty")?.remove();
  if (hoveredAgent && !agentIds.has(hoveredAgent.dataset.threadId)) hoveredAgent = undefined;
  if (document.activeElement?.classList.contains("agent-badge"))
    focusedAgent = document.activeElement;
  families.forEach(({ session, agents, unread }, index) => {
    let card = rows.get(session.threadId);
    if (!card) {
      card = document.createElement("article");
      card.className = "session-card";
      card.innerHTML = `<button class="session" type="button"><span class="session-avatar"><span class="harness-icon"></span><span class="indicator" aria-hidden="true"></span></span><span class="session-copy"><strong></strong><small></small></span><span class="session-end"><span class="session-state"></span><span class="unread"></span></span></button><div class="agent-strip" role="group" aria-label="" hidden></div>`;
      card.querySelector(".session").addEventListener(
        "click",
        () => void action({ type: "open", threadId: session.threadId }),
        { signal },
      );
      rows.set(session.threadId, card);
    }
    if (list.children[index] !== card) list.insertBefore(card, list.children[index] ?? null);
    const name = session.title || message("untitled");
    const stateKey = `state${session.state[0].toUpperCase()}${session.state.slice(1)}`;
    card.dataset.state = session.state;
    const strip = card.querySelector(".agent-strip");
    strip.setAttribute("aria-label", message("delegatedAgents", { count: agents.length }));
    strip.dataset.count = String(agents.length);
    strip.hidden = agents.length === 0;
    agents.forEach((agent, agentIndex) => {
      let badge = agentBadges.get(agent.threadId);
      if (!badge) {
        badge = document.createElement("button");
        badge.type = "button";
        badge.className = "agent-badge";
        badge.innerHTML = `<span class="harness-icon"></span>`;
        badge.dataset.threadId = agent.threadId;
        badge.addEventListener("click", () => void action({ type: "open", threadId: agent.threadId }), { signal });
        badge.addEventListener("pointerleave", (event) => {
          if (event.pointerType !== "mouse") return;
          if (hoveredAgent === badge) hoveredAgent = undefined;
          if (!keyboardNavigation) focusedAgent = undefined;
          updateAgentStack(badge.closest(".session-card"), hoveredAgent, focusedAgent);
          updateAgentSummary();
        }, { signal });
        badge.addEventListener("pointerenter", (event) => {
          if (event.pointerType !== "mouse") return;
          hoveredAgent = badge;
          updateAgentStack(badge.closest(".session-card"), hoveredAgent);
          updateAgentSummary();
        }, { signal });
        badge.addEventListener("focus", () => {
          if (!keyboardNavigation) return;
          focusedAgent = badge;
          updateAgentStack(badge.closest(".session-card"), focusedAgent);
          updateAgentSummary();
        }, { signal });
        badge.addEventListener("blur", () => {
          if (focusedAgent === badge) focusedAgent = undefined;
          updateAgentStack(badge.closest(".session-card"), hoveredAgent);
          updateAgentSummary();
        }, { signal });
        agentBadges.set(agent.threadId, badge);
      }
      badge.dataset.state = agent.state;
      const agentName = agent.harness?.name || message("unknownAgent");
      const agentTitle = agent.title || message("untitled");
      const agentState = message(`state${agent.state[0].toUpperCase()}${agent.state.slice(1)}`);
      badge.dataset.agentName = agentName;
      badge.dataset.summary = `${agentTitle} · ${agentState}`;
      badge.setAttribute("aria-label", `${agentName} · ${badge.dataset.summary}`);
      if (strip.children[agentIndex] !== badge)
        strip.insertBefore(badge, strip.children[agentIndex] ?? null);
      renderHarnessIcon(badge.querySelector(".harness-icon"), agent.harness);
    });
    while (strip.children.length > agents.length) strip.lastElementChild.remove();
    updateAgentStack(card);
    renderHarnessIcon(card.querySelector(".session .harness-icon"), session.harness);
    card.querySelector(".session-copy strong").textContent = name;
    const agentName = session.harness?.name || message("unknownAgent");
    card.querySelector(".session-copy small").textContent = `${agentName} · ${session.project}`;
    card.querySelector(".session-state").textContent = message(stateKey);
    card.querySelector(".unread").textContent = String(unread.length);
    card.querySelector(".unread").hidden = !unread.length;
    const sessionButton = card.querySelector(".session");
    sessionButton.dataset.state = session.state;
    sessionButton.title = `${message("openSession")} · ${name} · ${agentName}`;
    sessionButton.setAttribute(
      "aria-label",
      `${message("openSession")} · ${name} · ${agentName} · ${session.project} · ${message(stateKey)}`,
    );
  });
  if (activeBadge?.isConnected && activeBadge !== document.activeElement) {
    focusedAgent = activeBadge;
    activeBadge.focus({ preventScroll: true });
  }
  if (focusedAgent && !focusedAgent.isConnected) {
    focusedAgent = undefined;
    agentSummary.hidden = true;
  }
  updateAgentSummary();
};
const presentCompletion = (results, activity) => {
  if (!results.length || snapshot?.settings.completionPopup === false) return;
  for (const result of results) {
    const session = (activity.sessions ?? []).find((item) => item.threadId === result.threadId);
    if (session) showCompletionToast(session, result);
  }
};
const refresh = () =>
  (refreshing ??= (async () => {
    try {
      const response = await fetch("state", { signal });
      if (!response.ok) throw new Error("Window state unavailable");
      const state = await response.json();
      if (stopped) return;
      sessionReadMarkers = parseSessionReadMarkers(state.sessionRead);
      const pet = state.selected;
      if (resultPet !== pet?.digest || pendingResult?.epoch !== state.activity.epoch) pendingResult = undefined;
      resultPet = pet?.digest;
      const result = resultEvents.read(state.activity);
      const completed = completionEvents.read(state.activity);
      if (pet?.renderer === "otter-maid" && result) pendingResult = mergeResults(pendingResult, result);
      snapshot = state;
      if (pet && identity !== pet.digest) {
        sprite?.dispose();
        sprite = undefined;
        const next = await createSprite(
          query("canvas"),
          `sprite?v=${encodeURIComponent(pet.digest)}`,
          signal,
          pet.renderer,
        );
        if (stopped) {
          next.dispose();
          return;
        }
        sprite = next;
        identity = pet.digest;
      }
      if (stopped) return;
      const { status } = petState(state.activity);
      updateSpriteState();
      const size = state.settings.size ?? 192;
      sizeSlider.accept(
        state.sizeState ?? {
          size,
          committedSize: size,
          revision: 0,
          committedRevision: 0,
        },
      );
      root.dataset.locked = String(state.settings.lockPosition === true);
      query(".pet-button").setAttribute(
        "aria-label",
        message(state.settings.lockPosition ? "lockedPet" : "pet"),
      );
      const isWorking = status === "working";
      const statusTitle = translate("zh-CN", isWorking ? "working" : status);
      const { running, waiting } = state.activity;
      const statusSummary = isWorking
        ? `${running} 个任务运行中`
        : translate("zh-CN", "summary", { running, waiting });
      if (query(".status strong").textContent !== statusTitle)
        query(".status strong").textContent = statusTitle;
      if (query(".status span").textContent !== statusSummary)
        query(".status span").textContent = statusSummary;
      query(".status").dataset.state = status;
      query(".status").dataset.running = String(isWorking);
      query(".status").hidden = state.settings.showStatus === false;
      query(".pet-stage").dataset.status = String(state.settings.showStatus !== false);
      query(".hover-expand").checked = state.settings.hoverExpand !== false;
      query(".completion-popup").checked = state.settings.completionPopup !== false;
      query(".show-status").checked = state.settings.showStatus !== false;
      query(".lock-position").checked = state.settings.lockPosition === true;
      renderSessions(state.activity);
      presentCompletion(completed, state.activity);
      document.title = `${pet?.name ?? "Pet Companion"} · ${message(status)}`;
      layoutChanged();
    } catch {
      if (!stopped) query(".status strong").textContent = message("reconnecting");
    }
  })().finally(() => {
    refreshing = undefined;
  }));
const tick = async () => {
  await refresh();
  if (!stopped) poll = setTimeout(tick, 1500);
};
window.addEventListener(
  "pagehide",
  () => {
    stopped = true;
    sizeEvents?.close();
    sizeSlider.dispose();
    controller.abort();
    clearTimeout(poll);
    clearTimeout(hoverTimer);
    cancelCollapse();
    clearTimeout(feedbackTimer);
    clearTimeout(completionToastFrame);
    for (const timer of completionToastTimers.values()) clearTimeout(timer);
    for (const timer of completionToastExitTimers.values()) clearTimeout(timer);
    completionToastTimers.clear();
    completionToastExitTimers.clear();
    completionToasts.clear();
    sprite?.dispose();
    resize.disconnect();
  },
  { once: true },
);
updateHitRegions();
void tick();
