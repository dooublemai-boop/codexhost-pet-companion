import { createSprite, petState } from "../shared/sprite.mjs";
import { translate } from "./strings.mjs";
import { createHarnessIcons } from "./harness-icons.mjs";
import { createSizeSlider } from "../shared/size-slider.mjs";
import { groupSessionFamilies } from "../shared/session-families.mjs";
import { createResultEvents, mergeResults } from "../shared/result-events.mjs";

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
    <div class="window-preferences" id="window-preferences" hidden><p class="preference-intro" data-label="preferencesHint"></p><div class="preference-fields"><label class="size-setting"><span data-label="size"></span><output class="size-value"></output><input class="size" type="range" min="120" max="260" step="4"></label><label><span><strong data-label="hover"></strong><small data-label="hoverHint"></small></span><input class="hover-expand" type="checkbox" role="switch"></label><label><span><strong data-label="bubble"></strong><small data-label="bubbleHint"></small></span><input class="show-status" type="checkbox" role="switch"></label><label><span><strong data-label="lock"></strong><small data-label="lockHint"></small></span><input class="lock-position" type="checkbox" role="switch"></label></div><button class="back secondary" data-label="back"></button><button class="hide quiet" data-label="hide"></button></div>
    <p class="feedback" role="status" hidden></p>
  </section>
  <div class="pet-stage"><button class="pet-button" aria-controls="overview" aria-expanded="false"><canvas aria-hidden="true"></canvas></button>
  <button class="status" aria-controls="overview" aria-expanded="false"><strong></strong><span></span></button></div>
</div>
<div class="agent-summary" aria-hidden="true" hidden><strong></strong><small></small></div>`;
const query = (selector) => root.querySelector(selector);
for (const node of root.querySelectorAll("[data-label]"))
  node.textContent = message(node.dataset.label);
query(".session-list").setAttribute("aria-label", message("sessions"));
query(".hide").title = message("hideHint");
query(".size").setAttribute("aria-label", message("size"));
query(".session-list").title = message("more");
query(".hide").setAttribute("aria-label", message("hide"));
const controller = new AbortController();
const signal = controller.signal;
const renderHarnessIcon = createHarnessIcons(signal, message("unknownAgent"));
const on = (selector, type, listener) =>
  query(selector).addEventListener(type, listener, { signal });
let sprite, identity, snapshot, refreshing, poll, hoverTimer, leaveTimer, feedbackTimer, dragStart;
const resultEvents = createResultEvents();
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
  const regions = [...root.querySelectorAll(".pet-button, .status, .session-card, .window-preferences, .feedback")]
    .map((node) => node.getBoundingClientRect())
    .filter((rect) => rect.width > 0 && rect.height > 0)
    .map(({ x, y, width, height }) => ({ x: Math.max(0, x), y: Math.max(0, y), width, height }));
  void window.codexhostWindow?.setHitRegions(regions).then((supported) => {
    if (!supported) document.documentElement.dataset.clickThrough = "false";
  }).catch(() => undefined);
};
const layoutChanged = () => {
  updateAgentSummary();
  for (const card of rows.values()) updateAgentStack(card);
  updateHitRegions();
};
const resize = new ResizeObserver(layoutChanged);
resize.observe(query(".companion"));
resize.observe(query(".session-panel"));
resize.observe(sessionList);
on(".session-list", "scroll", layoutChanged);
window.addEventListener("resize", layoutChanged, { signal });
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
  pointerInside = query(".companion").contains(event.target);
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
on(".status", "click", toggle);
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
      body: JSON.stringify(input),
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
for (const [selector, key] of [
  [".hover-expand", "hoverExpand"],
  [".show-status", "showStatus"],
  [".lock-position", "lockPosition"],
])
  on(selector, "change", (event) => void configure({ [key]: event.target.checked }));

const renderSessions = (activity) => {
  const list = sessionList;
  const families = groupSessionFamilies(activity.sessions ?? []);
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
  families.forEach(({ session, agents }, index) => {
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
    const familyIds = new Set([session.threadId, ...agents.map((agent) => agent.threadId)]);
    const unread = activity.notifications.filter((item) => familyIds.has(item.threadId)).length;
    card.querySelector(".unread").textContent = String(unread);
    card.querySelector(".unread").hidden = !unread;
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
const refresh = () =>
  (refreshing ??= (async () => {
    try {
      const response = await fetch("state", { signal });
      if (!response.ok) throw new Error("Window state unavailable");
      const state = await response.json();
      if (stopped) return;
      const pet = state.selected;
      if (resultPet !== pet?.digest || pendingResult?.epoch !== state.activity.epoch) pendingResult = undefined;
      resultPet = pet?.digest;
      const result = resultEvents.read(state.activity);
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
      query(".status strong").textContent = message(status);
      query(".status span").textContent = message("summary", state.activity);
      query(".status").dataset.state = status;
      query(".status").hidden = state.settings.showStatus === false;
      query(".hover-expand").checked = state.settings.hoverExpand !== false;
      query(".show-status").checked = state.settings.showStatus !== false;
      query(".lock-position").checked = state.settings.lockPosition === true;
      renderSessions(state.activity);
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
    sprite?.dispose();
    resize.disconnect();
  },
  { once: true },
);
updateHitRegions();
void tick();
