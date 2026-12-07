import { createSprite, petState, spriteBlob } from "../shared/sprite.mjs";
import { projectThreadTreeSnapshot } from "../shared/desktop-sync.mjs";

export function activate(api) {
  const hasTabIcon = Boolean(api?.tabIcon);
  const hasTree = typeof api?.threads?.watchTree === "function";
  const hasSession =
    typeof api?.session?.getActive === "function" || typeof api?.session?.onChange === "function";
  if (!hasTabIcon && !hasTree && !hasSession) return;

  let stopped = false,
    timer,
    syncTimer,
    identity,
    avatar,
    updating,
    treeUnsubscribe,
    sessionUnsubscribe;
  const clientId = `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const harnessNames = new Map();
  let parents = {};
  let delegations = {};
  let nodes = {};
  let activeSession = null;
  let lastSyncFingerprint = "";

  const dispose = (subscription) => {
    try {
      if (typeof subscription === "function") subscription();
      else subscription?.unsubscribe?.();
    } catch {
      // Subscriptions may already be closed.
    }
  };
  const visibleActiveThreadId = () => {
    if (typeof document !== "undefined" && document.hidden) return "";
    if (!activeSession || activeSession.isBlank === true) return "";
    return typeof activeSession.id === "string" ? activeSession.id : "";
  };
  const isFocused = () =>
    typeof document !== "undefined" &&
    !document.hidden &&
    (typeof document.hasFocus !== "function" || document.hasFocus());

  const scheduleWebSync = () => {
    if (stopped || !api?.backend?.invoke || (!hasTree && !hasSession)) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncTimer = undefined;
      if (stopped) return;
      const activeThreadId = visibleActiveThreadId();
      const payload = {
        clientId,
        parents,
        ...(Object.keys(delegations).length ? { delegations } : {}),
        nodes,
        ...(activeThreadId ? { activeThreadId } : {}),
        ...(isFocused() ? { focused: true } : {}),
      };
      let fingerprint;
      try {
        fingerprint = JSON.stringify(payload);
      } catch {
        return;
      }
      if (fingerprint === lastSyncFingerprint) return;
      Promise.resolve()
        .then(() => api.backend.invoke("syncWeb", payload))
        .then(() => {
          if (!stopped) lastSyncFingerprint = fingerprint;
        })
        .catch(() => {});
    }, 100);
  };

  if (hasTree) {
    try {
      treeUnsubscribe = api.threads.watchTree((snapshot) => {
        try {
          if (stopped || !snapshot || typeof snapshot !== "object") return;
          const projected = projectThreadTreeSnapshot(snapshot, {
            harnessNames,
            describeHarness: (id) => api.harnesses?.describe?.(id),
          });
          parents = projected.parents;
          delegations = projected.delegations;
          nodes = projected.nodes;
          scheduleWebSync();
        } catch {
          // Ignore malformed tree notifications.
        }
      });
    } catch {
      // Optional API may be temporarily unavailable.
    }
  }
  if (hasSession) {
    try {
      activeSession = api.session?.getActive?.() ?? null;
    } catch {
      activeSession = null;
    }
    try {
      if (typeof api.session?.onChange === "function") {
        sessionUnsubscribe = api.session.onChange((session) => {
          if (stopped) return;
          activeSession = session ?? null;
          scheduleWebSync();
        });
      }
    } catch {
      // Optional session listener may be unavailable.
    }
    scheduleWebSync();
  }

  let seen;
  try {
    seen = JSON.parse(sessionStorage.getItem("cx-pet-notifications") ?? "null");
  } catch {
    seen = null;
  }
  seen ??= { epoch: "", revision: 0 };
  const update = () => {
    if (!hasTabIcon) return Promise.resolve();
    return (updating ??= (async () => {
      try {
        const state = await api.backend.invoke("status");
        if (stopped) return;
        const { unread } = petState(state.activity, seen);
        if (
          !state.settings.faviconNotifications ||
          !state.selected ||
          !unread.length ||
          document.hidden
        ) {
          api.tabIcon.set(null);
        } else {
          const pet = state.selected;
          if (identity !== pet.digest) {
            const blob = await spriteBlob(api, pet, api.signal);
            const url = URL.createObjectURL(blob);
            try {
              const next = await createSprite(
                document.createElement("canvas"),
                url,
                api.signal,
                pet.renderer,
              );
              if (stopped) {
                next.dispose();
                return;
              }
              avatar = next.avatar();
              next.dispose();
              identity = pet.digest;
            } finally {
              URL.revokeObjectURL(url);
            }
          }
          if (!stopped && !document.hidden && petState(state.activity, seen).unread.length)
            api.tabIcon.set(avatar);
        }
      } catch {
        if (!stopped) api.tabIcon.set(null);
      }
    })().finally(() => {
      updating = undefined;
      if (!stopped) {
        clearTimeout(timer);
        timer = setTimeout(update, 2500);
      }
    }));
  };
  const acknowledged = (event) => {
    if (
      !event.detail ||
      typeof event.detail.epoch !== "string" ||
      !Number.isInteger(event.detail.revision)
    )
      return;
    seen = event.detail;
    try {
      sessionStorage.setItem("cx-pet-notifications", JSON.stringify(seen));
    } catch {}
    if (hasTabIcon) api.tabIcon.set(null);
  };
  const visible = () => {
    scheduleWebSync();
    if (!hasTabIcon) return;
    clearTimeout(timer);
    if (!document.hidden) void update();
    else api.tabIcon.set(null);
  };
  const focusChanged = () => scheduleWebSync();
  if (typeof document !== "undefined") {
    if (hasTabIcon) document.addEventListener("cx-pet-ack", acknowledged);
    document.addEventListener("visibilitychange", visible);
  }
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("focus", focusChanged);
    window.addEventListener("blur", focusChanged);
  }
  if (hasTabIcon) void update();

  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    clearTimeout(syncTimer);
    dispose(treeUnsubscribe);
    dispose(sessionUnsubscribe);
    treeUnsubscribe = sessionUnsubscribe = undefined;
    if (typeof document !== "undefined") {
      if (hasTabIcon) document.removeEventListener("cx-pet-ack", acknowledged);
      document.removeEventListener("visibilitychange", visible);
    }
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("focus", focusChanged);
      window.removeEventListener("blur", focusChanged);
    }
    if (hasTabIcon) api.tabIcon.set(null);
    if (api?.backend?.invoke && (hasTree || hasSession)) {
      try {
        const result = api.backend.invoke("syncWeb", { clientId, disconnect: true });
        if (result && typeof result.catch === "function") result.catch(() => {});
      } catch {
        // Disconnect notification is best effort during teardown.
      }
    }
  };
  if (api.signal?.aborted) cleanup();
  else api.signal?.addEventListener?.("abort", cleanup, { once: true });
  return cleanup;
}
