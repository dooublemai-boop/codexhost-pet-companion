const MAX_READ_MARKERS = 256;

export function parseSessionReadMarkers(value) {
  const markers = new Map();
  if (!Array.isArray(value)) return markers;
  for (const entry of value.slice(-MAX_READ_MARKERS)) {
    if (!Array.isArray(entry) || entry.length !== 2) continue;
    const [threadId, marker] = entry;
    if (
      typeof threadId !== "string" ||
      !threadId ||
      threadId.length > 1024 ||
      !marker ||
      typeof marker.epoch !== "string" ||
      !Number.isSafeInteger(marker.revision) ||
      marker.revision < 0
    ) continue;
    markers.delete(threadId);
    markers.set(threadId, { epoch: marker.epoch, revision: marker.revision });
  }
  return markers;
}

export function sessionFamilyActivity(family, activity, readMarkers) {
  const threadIds = new Set([family.session.threadId, ...family.agents.map((agent) => agent.threadId)]);
  const unread = (activity.notifications ?? []).filter((notification) => {
    if (!threadIds.has(notification.threadId)) return false;
    const marker = readMarkers.get(notification.threadId);
    return !marker || marker.epoch !== activity.epoch || notification.revision > marker.revision;
  });
  const sessions = [family.session, ...family.agents];
  return {
    ...family,
    unread,
    active: sessions.some((session) => session.state === "running" || session.state === "waiting"),
  };
}

export function sessionReadThrough(activity, threadId) {
  return {
    epoch: activity.epoch,
    revision: Math.max(
      0,
      ...(activity.notifications ?? [])
        .filter((notification) => notification.threadId === threadId)
        .map((notification) => notification.revision),
    ),
  };
}

export function visibleSessionFamilies(families, activity, readMarkers) {
  return families
    .map((family) => sessionFamilyActivity(family, activity, readMarkers))
    .filter(({ active, unread }) => active || unread.length > 0);
}
