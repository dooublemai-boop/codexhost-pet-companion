const LIMITS = { parents: 512, nodes: 256, unread: 512 };
const MAX_ID = 1024;
const MAX_TEXT = 2048;
const STATUSES = new Set(["running", "waiting", "idle", "unknown", "completed", "failed"]);

const cleanString = (value, max = MAX_TEXT) =>
  typeof value === "string" && value.length > 0 && value.length <= max ? value : "";
const record = (value) => value && typeof value === "object" && !Array.isArray(value) ? value : {};

export function sanitizeDesktopSync(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { parents: {}, nodes: {}, unread: {} };
  if (input.disconnect === true) return { disconnect: true, parents: {}, nodes: {}, unread: {} };

  const parents = {};
  for (const [threadId, parentId] of Object.entries(record(input.parents)).slice(0, LIMITS.parents)) {
    const id = cleanString(threadId, MAX_ID);
    const parent = cleanString(parentId, MAX_ID);
    if (id && parent && id !== parent) parents[id] = parent;
  }
  const nodes = {};
  for (const [threadId, value] of Object.entries(record(input.nodes)).slice(0, LIMITS.nodes)) {
    const id = cleanString(threadId, MAX_ID);
    if (!id || !value || typeof value !== "object" || Array.isArray(value)) continue;
    const status = STATUSES.has(value.status) ? value.status : "unknown";
    const node = {
      harnessId: cleanString(value.harnessId, 128),
      status,
      archived: value.archived === true,
    };
    const title = cleanString(value.title);
    const harnessName = cleanString(value.harnessName, 256);
    if (title) node.title = title;
    if (harnessName) node.harnessName = harnessName;
    if (Number.isFinite(value.updatedAtMs) && value.updatedAtMs >= 0) node.updatedAtMs = value.updatedAtMs;
    nodes[id] = node;
  }
  const unread = {};
  for (const [threadId, value] of Object.entries(record(input.unread)).slice(0, LIMITS.unread)) {
    const id = cleanString(threadId, MAX_ID);
    if (id && typeof value === "boolean") unread[id] = value;
  }
  return { parents, nodes, unread };
}

const asSession = (threadId, node, parentThreadId) => {
  const harnessId = node.harnessId || "codex";
  return {
    threadId,
    ...(parentThreadId ? { parentThreadId } : {}),
    title: node.title || "",
    project: "",
    harness: { id: harnessId, name: node.harnessName || (harnessId === "codex" ? "Codex" : harnessId) },
    state: node.status === "running" || node.status === "waiting" ? node.status : node.status === "unknown" ? "idle" : node.status,
    updatedAt: Math.floor((node.updatedAtMs ?? 0) / 1000),
  };
};

export function mergeActivityWithDesktop(activity, desktopState) {
  const source = activity && typeof activity === "object" ? activity : {};
  const desktop = desktopState && typeof desktopState === "object" ? desktopState : {};
  const parents = record(desktop.parents);
  const nodes = record(desktop.nodes);
  const sessions = (Array.isArray(source.sessions) ? source.sessions : []).map((session) => {
    const node = nodes[session.threadId];
    return {
      ...session,
      ...(!session.parentThreadId && parents[session.threadId] && parents[session.threadId] !== session.threadId
        ? { parentThreadId: parents[session.threadId] } : {}),
      ...(!session.title && node?.title ? { title: node.title } : {}),
    };
  });
  const existing = new Map(sessions.map((session) => [session.threadId, session]));
  const activeIds = Object.entries(nodes)
    .filter(([, node]) => !node.archived && (node.status === "running" || node.status === "waiting"))
    .sort(([, a], [, b]) => (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0))
    .map(([id]) => id);
  const seeds = activeIds.filter((id) => !existing.has(id));
  const included = new Set(seeds);
  for (const id of seeds) {
    let parent = parents[id];
    const seen = new Set([id]);
    while (parent && !seen.has(parent) && nodes[parent]) {
      seen.add(parent);
      included.add(parent);
      parent = parents[parent];
    }
  }
  const added = [];
  for (const id of included) {
    if (existing.has(id) || !nodes[id]) continue;
    const node = nodes[id];
    const parent = parents[id];
    added.push(asSession(id, node, parent && parent !== id ? parent : undefined));
  }
  const initial = sessions.slice(0, 32);
  const output = [...initial, ...added];
  const deduped = [...new Map(output.map((session) => [session.threadId, session])).values()];
  const activityActive = sessions.filter((session) => session.state === "running" || session.state === "waiting");
  const seededRunning = added.filter((session) => session.state === "running").length;
  const seededWaiting = added.filter((session) => session.state === "waiting").length;
  const prioritized = [
    ...activityActive,
    ...added.filter((session) => session.state === "running" || session.state === "waiting"),
    ...added.filter((session) => session.state !== "running" && session.state !== "waiting"),
    ...deduped.filter((session) => !activityActive.includes(session) && !added.includes(session)),
  ];
  const limited = [...new Map(prioritized.map((session) => [session.threadId, session])).values()].slice(0, 32);
  return {
    ...source,
    sessions: limited.length ? limited : deduped.slice(0, 32),
    running: Math.max(0, Number.isFinite(source.running) ? source.running : 0) + seededRunning,
    waiting: Math.max(0, Number.isFinite(source.waiting) ? source.waiting : 0) + seededWaiting,
    notifications: Array.isArray(source.notifications) ? source.notifications : [],
  };
}

export function extractDesktopReadIds(desktopState) {
  return Object.entries(record(desktopState?.unread))
    .filter(([, unread]) => unread === false)
    .map(([threadId]) => threadId);
}
