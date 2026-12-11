import { randomUUID } from "node:crypto";
import { createLibrary } from "./library.mjs";
import { markets, searchMarket } from "./markets.mjs";
import { download } from "./network.mjs";
import { normalizeMarketProxy } from "./proxy.mjs";
import { createPetUpload } from "./pet-upload.mjs";
import { PET_PACKAGE_LIMIT } from "../shared/pet-package.mjs";
import { imageInfo } from "./archive.mjs";
import { createWindowServer } from "./window-server.mjs";
import { createSizePreview } from "./size-preview.mjs";
import { DEFAULT_PET_KEY, isBuiltinPetKey } from "./builtin.mjs";
import { parseSessionReadMarkers, sessionReadThrough } from "../shared/session-visibility.mjs";
import {
  combineClientSyncs,
  mergeActivityWithDesktop,
  sanitizeDesktopSync,
} from "../shared/desktop-sync.mjs";

const EMPTY_ACTIVITY = {
  epoch: "",
  revision: 0,
  running: 0,
  waiting: 0,
  sessions: [],
  notifications: [],
};
const defaults = {
  selectedKey: DEFAULT_PET_KEY,
  desktopVisible: true,
  faviconNotifications: true,
  hoverExpand: true,
  completionPopup: true,
  showStatus: true,
  lockPosition: false,
  size: 192,
  marketProxy: "",
};

export async function activate(ctx) {
  if (!ctx.activity)
    throw new Error("Update CodexHost to a version with extension activity services");
  const library = await createLibrary(ctx.dataDir);
  const uploads = createPetUpload();
  const controller = new AbortController();
  const catalog = new Map();
  const previews = new Map();
  let values = { ...defaults, ...(await ctx.readSettings()) };
  let activity = EMPTY_ACTIVITY;
  const syncSources = new Map();
  let job = null;
  let mutation = Promise.resolve();
  let windowError = "";
  let windowAttempt = 0;
  let refreshing;
  let timer;
  let nativeSeen = { epoch: "", revision: 0 };
  let windowServer;
  let sizePreview;
  let closed = false;
  let lastWindowStateKey = "";
  let openSeq = 0;
  let pendingOpen = null;
  const selected = () => library.get(values.selectedKey) ?? library.get(DEFAULT_PET_KEY);
  const describe = (pet) => {
    if (!pet) return null;
    const { manifest, licenses, ...publicPet } = pet;
    return publicPet;
  };
  const combinedSync = () => combineClientSyncs(syncSources.values());
  const mergedActivity = () => mergeActivityWithDesktop(activity, combinedSync());
  const nativeActivity = () => {
    const merged = mergedActivity();
    return {
      ...merged,
      notifications: merged.notifications.filter(
        (item) => nativeSeen.epoch !== merged.epoch || item.revision > nativeSeen.revision,
      ),
    };
  };
  const windowState = () => {
    const sync = combinedSync();
    return {
      selected: describe(selected()),
      settings: { ...values, size: sizePreview?.state().size ?? values.size },
      sessionRead: [...parseSessionReadMarkers(values.sessionRead)],
      sizeState: sizePreview?.state(),
      activity: nativeActivity(),
      desktopUnread: Object.entries(sync.unread).filter(([, value]) => typeof value === "boolean"),
    };
  };
  const publishStateUpdate = () => {
    if (closed || !windowServer) return;
    const current = windowState();
    const key = JSON.stringify({
      selected: current.selected?.digest ?? "",
      settings: {
        desktopVisible: current.settings.desktopVisible,
        faviconNotifications: current.settings.faviconNotifications,
        hoverExpand: current.settings.hoverExpand,
        completionPopup: current.settings.completionPopup,
        showStatus: current.settings.showStatus,
        lockPosition: current.settings.lockPosition,
        size: values.size,
      },
      sessionRead: current.sessionRead,
      activity: current.activity,
      desktopUnread: current.desktopUnread,
    });
    if (key === lastWindowStateKey) return;
    lastWindowStateKey = key;
    windowServer.publish({ type: "state" });
  };
  const settlePendingOpen = (ok) => {
    const current = pendingOpen;
    if (!current) return;
    pendingOpen = null;
    clearTimeout(current.timer);
    current.resolve(ok);
  };
  const shouldRouteOpenToDesktop = () => {
    const desktop = syncSources.get("desktop");
    if (!desktop?.canNavigate) return false;
    if (desktop.focused) return true;
    const hasFocusedWeb = [...syncSources.values()].some(
      (entry) => entry.source === "web" && entry.focused === true,
    );
    return !hasFocusedWeb;
  };
  const requestDesktopOpen = (threadId, timeoutMs = 1500) => {
    settlePendingOpen(false);
    return new Promise((resolve) => {
      const id = ++openSeq;
      const openTimer = setTimeout(() => {
        if (pendingOpen?.id !== id) return;
        pendingOpen = null;
        resolve(false);
      }, timeoutMs);
      openTimer.unref?.();
      pendingOpen = { id, threadId, expiresAt: Date.now() + 15_000, timer: openTimer, resolve };
    });
  };
  const markSessionRead = async (threadId, readThrough) => {
    if (
      !threadId ||
      !readThrough ||
      readThrough.epoch !== activity.epoch ||
      !Number.isSafeInteger(readThrough.revision) ||
      readThrough.revision < 0 ||
      readThrough.revision > activity.revision
    ) {
      return;
    }
    const existingLocal = parseSessionReadMarkers(values.sessionRead).get(threadId);
    if (existingLocal?.epoch === readThrough.epoch && existingLocal.revision >= readThrough.revision) {
      return;
    }
    await serialize(async () => {
      if (closed || activity.epoch !== readThrough.epoch) return;
      const current = await ctx.readSettings();
      const markers = parseSessionReadMarkers(current.sessionRead);
      const existing = markers.get(threadId);
      const nextRevision =
        existing?.epoch === readThrough.epoch
          ? Math.max(existing.revision, readThrough.revision)
          : readThrough.revision;
      if (existing?.epoch === readThrough.epoch && existing.revision >= nextRevision) return;
      markers.delete(threadId);
      markers.set(threadId, { epoch: readThrough.epoch, revision: nextRevision });
      values = await ctx.writeSettings({
        ...current,
        sessionRead: [...markers].slice(-256),
      });
    });
    publishStateUpdate();
  };
  const syncActiveWebReads = async () => {
    if (closed || !activity.epoch) return;
    const activeIds = combinedSync().activeThreadIds ?? [];
    if (!activeIds.length) return;
    const merged = mergedActivity();
    for (const threadId of activeIds) {
      const session = merged.sessions.find((item) => item.threadId === threadId);
      if (session?.state === "waiting") continue;
      const readThrough = sessionReadThrough(activity, threadId);
      if (readThrough.revision > 0) await markSessionRead(threadId, readThrough);
    }
  };
  const snapshot = () => ({
    pets: library.list().map(describe),
    selected: describe(selected()),
    settings: { ...values, size: sizePreview?.state().size ?? values.size },
    sessionRead: [...parseSessionReadMarkers(values.sessionRead)],
    sizeState: sizePreview?.state(),
    activity: mergedActivity(),
    job,
    windowError,
    capabilities: {
      activity: true,
      windows: ctx.windows?.available === true,
      clickThroughSupported: ctx.windows?.clickThroughSupported === true,
    },
  });
  const acknowledge = (input) => {
    if (
      !input ||
      input.epoch !== activity.epoch ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      input.revision > activity.revision
    )
      throw new Error("Notification state changed; refresh before acknowledging");
    nativeSeen = {
      epoch: input.epoch,
      revision: Math.max(
        nativeSeen.epoch === input.epoch ? nativeSeen.revision : 0,
        input.revision,
      ),
    };
    publishStateUpdate();
    return null;
  };
  const serialize = (run) => {
    const result = mutation.then(run);
    mutation = result.catch(() => undefined);
    return result;
  };
  const configure = (change, sizeRequest) =>
    serialize(async () => {
      if (closed) throw new Error("Extension is closed");
      if (sizeRequest && !sizePreview.claim(sizeRequest, true)) return snapshot();
      const current = await ctx.readSettings();
      const next = { ...defaults, ...current };
      if (Object.hasOwn(change, "marketProxy")) next.marketProxy = normalizeMarketProxy(change.marketProxy);
      if (Object.hasOwn(change, "selectedKey")) {
        if (change.selectedKey !== "" && !library.get(change.selectedKey))
          throw new Error("Pet is not installed");
        next.selectedKey = change.selectedKey || DEFAULT_PET_KEY;
      }
      for (const key of [
        "desktopVisible",
        "faviconNotifications",
        "hoverExpand",
        "completionPopup",
        "showStatus",
        "lockPosition",
      ]) {
        if (Object.hasOwn(change, key)) {
          if (typeof change[key] !== "boolean") throw new Error("Invalid setting");
          next[key] = change[key];
        }
      }
      if (Object.hasOwn(change, "size")) {
        if (!Number.isInteger(change.size) || change.size < 120 || change.size > 260)
          throw new Error("Pet size must be between 120 and 260");
        next.size = change.size;
      }
      values = await ctx.writeSettings(next);
      if (Object.hasOwn(change, "size")) sizePreview.committed();
      publishStateUpdate();
      return snapshot();
    });
  sizePreview = createSizePreview({
    readSize: () => values.size,
    publish: (preview) => windowServer?.publish({ type: "size", ...preview }),
  });
  windowServer = await createWindowServer({
    extensionDir: ctx.extensionDir,
    state: () => windowState(),
    sprite: async () =>
      selected() ? { mime: selected().mime, bytes: await library.sprite(selected().key) } : null,
    harness: async (id) => {
      if (!mergedActivity().sessions.some((session) => session.harness?.id === id)) return null;
      return (await ctx.harnesses?.describe(id)) ?? null;
    },
    action: async (input) => {
      if (input.type === "acknowledge") {
        acknowledge(input);
      } else if (input.type === "preview-size") {
        return serialize(() => sizePreview.preview(input));
      } else if (input.type === "configure") {
        if (
          !input.values ||
          typeof input.values !== "object" ||
          Array.isArray(input.values) ||
          Object.keys(input.values).some(
            (key) => !["size", "hoverExpand", "completionPopup", "showStatus", "lockPosition"].includes(key),
          )
        )
          throw new Error("Invalid window preferences");
        const result = await configure(input.values, input.sizeRequest);
        if (input.sizeRequest) return result.sizeState;
      } else if (input.type === "hide") {
        await configure({ desktopVisible: false });
        await ctx.windows?.close();
      } else if (input.type === "open") {
        if (
          input.threadId !== undefined &&
          !(mergedActivity().sessions ?? []).some((item) => item.threadId === input.threadId)
        )
          throw new Error("This session is no longer in the task summary");
        if (input.threadId !== undefined && ctx.windows?.openSession) {
          await ctx.windows.openSession(input.threadId);
        } else {
          let openedByDesktop = false;
          if (input.threadId !== undefined && shouldRouteOpenToDesktop()) {
            openedByDesktop = await requestDesktopOpen(input.threadId);
          }
          if (!openedByDesktop) {
            if (!ctx.windows?.showHost) throw new Error("Update CodexHost to open its main window");
            await ctx.windows.showHost(
              input.threadId === undefined ? "/" : `/?session=${encodeURIComponent(input.threadId)}`,
            );
          }
        }
        if (input.threadId !== undefined) await markSessionRead(input.threadId, input.readThrough);
      } else throw new Error("Unknown window action");
    },
  });
  const refresh = () =>
    (refreshing ??= (async () => {
      await serialize(async () => {
        const previousSize = values.size;
        values = { ...defaults, ...(await ctx.readSettings()) };
        if (values.size !== previousSize) sizePreview.refreshed();
      });
      activity = await ctx.activity.read();
      if (closed) return;
      await syncActiveWebReads();
      if (closed) return;
      publishStateUpdate();
      if (!values.desktopVisible || !selected()) {
        await ctx.windows?.close();
        windowError = "";
      } else if (ctx.windows?.available && Date.now() >= windowAttempt) {
        windowAttempt = Date.now() + 30_000;
        try {
          await ctx.windows.open({
            url: windowServer.url,
            width: ctx.windows.clickThroughSupported === false ? 360 : 640,
            height: ctx.windows.clickThroughSupported === false ? 420 : 500,
          });
          windowError = "";
        } catch (error) {
          windowError =
            error instanceof Error ? error.message.slice(0, 240) : "Could not open native window";
        }
      }
    })().finally(() => {
      refreshing = undefined;
      if (!closed)
        timer = setTimeout(() => {
          void refresh().catch(() => undefined);
        }, 1500);
    }));

  ctx.handle("status", () => snapshot());
  ctx.handle("syncDesktop", (input) => {
    const clean = sanitizeDesktopSync(input);
    if (clean.disconnect) {
      syncSources.delete("desktop");
      settlePendingOpen(false);
    } else {
      syncSources.set("desktop", { ...clean, source: "desktop" });
    }
    publishStateUpdate();
    return null;
  });
  ctx.handle("syncWeb", async (input) => {
    const rawId =
      input && typeof input === "object" && typeof input.clientId === "string"
        ? input.clientId.trim().slice(0, 128)
        : "default";
    const key = `web:${rawId || "default"}`;
    const clean = sanitizeDesktopSync(input);
    if (clean.disconnect) {
      syncSources.delete(key);
    } else {
      if (!syncSources.has(key)) {
        const webKeys = [...syncSources.keys()].filter((item) => item.startsWith("web:"));
        if (webKeys.length >= 16) syncSources.delete(webKeys[0]);
      }
      syncSources.set(key, { ...clean, source: "web" });
    }
    await syncActiveWebReads();
    publishStateUpdate();
    return null;
  });
  ctx.handle("pollOpen", ({ afterId = 0 } = {}) => {
    if (!pendingOpen || Date.now() >= pendingOpen.expiresAt) return null;
    if (Number.isSafeInteger(afterId) && pendingOpen.id <= afterId) return null;
    return { id: pendingOpen.id, threadId: pendingOpen.threadId };
  });
  ctx.handle("ackOpen", ({ id, ok } = {}) => {
    if (pendingOpen && pendingOpen.id === id) settlePendingOpen(ok === true);
    return null;
  });
  ctx.handle("acknowledge", acknowledge);
  ctx.handle("details", ({ key } = {}) => {
    const pet = library.get(key);
    if (!pet) throw new Error("Pet is not installed");
    return { manifest: pet.manifest, licenses: pet.licenses };
  });
  ctx.handle("previewSize", (input) => serialize(() => sizePreview.preview(input)));
  ctx.handle("configure", async (change) => {
    if (!change || typeof change !== "object" || Array.isArray(change))
      throw new Error("Invalid settings");
    const result = await configure(change, change.sizeRequest);
    windowAttempt = 0;
    clearTimeout(timer);
    void refresh().catch(() => undefined);
    return result;
  });
  ctx.handle("saveMarketProxy", async (input) => {
    let address;
    try {
      address = normalizeMarketProxy(input?.address);
    } catch {
      return { error: "invalidProxy" };
    }
    try {
      await configure({ marketProxy: address });
      return { address };
    } catch {
      return { error: "proxySaveFailed" };
    }
  });
  ctx.handle("markets", () => markets);
  ctx.handle("search", async (input) => {
    try {
      const result = await searchMarket(input ?? {}, controller.signal, values.marketProxy);
      for (const pet of result.pets) {
        catalog.set(pet.key, pet);
        if (catalog.size > 240) catalog.delete(catalog.keys().next().value);
      }
      return result;
    } catch (error) {
      return { error: error instanceof Error ? error.message.slice(0, 240) : "Market request failed" };
    }
  });
  ctx.handle("preview", async ({ key, offset = 0 } = {}) => {
    const pet = catalog.get(key) ?? library.get(key);
    if (!pet) return null;
    if (!Number.isInteger(offset) || offset < 0 || offset > 8 * 1024 * 1024)
      throw new Error("Invalid preview request");
    try {
      let preview = previews.get(key);
      if (!preview) {
        const bytes = await download(pet.previewUrl, {
          limit: 8 * 1024 * 1024,
          signal: controller.signal,
          proxy: values.marketProxy,
        });
        const info = imageInfo(bytes);
        if (info.width * info.height > 5_000_000)
          throw new Error("Preview dimensions exceed limit");
        preview = { bytes, ...info };
        previews.set(key, preview);
        if (previews.size > 16) previews.delete(previews.keys().next().value);
      }
      return {
        data: preview.bytes.subarray(offset, offset + 512 * 1024).toString("base64"),
        total: preview.bytes.length,
        mime: preview.mime,
        atlas: preview.width === 1536 && [1872, 2288].includes(preview.height),
      };
    } catch {
      return null;
    }
  });
  const assertPetJobIdle = () => {
    if (closed) throw new Error("Extension is closed");
    if (job?.state === "working") throw new Error("Wait for the current pet download or import to finish");
  };
  const startPetJob = (kind, key, install) => {
    const current = (job = { id: randomUUID(), kind, key, state: "working", error: "" });
    void (async () => {
      const pet = await install();
      if (closed) return;
      current.key = pet.key;
      try {
        await configure({ selectedKey: pet.key });
      } catch {
        throw new Error("The pet was added to your collection, but CodexHost could not save the selection");
      }
      current.state = "complete";
      windowAttempt = 0;
      void refresh().catch(() => undefined);
    })().catch((error) => {
      current.state = "failed";
      current.error = error instanceof Error ? error.message.slice(0, 240) : "Could not add the pet";
    });
    return current;
  };
  ctx.handle("install", ({ key } = {}) => {
    assertPetJobIdle();
    const pet = catalog.get(key);
    if (!pet) throw new Error("Refresh the market listing before downloading");
    return startPetJob("download", key, async () => {
      const zip = await download(pet.downloadUrl, {
        limit: PET_PACKAGE_LIMIT,
        signal: controller.signal,
        proxy: values.marketProxy,
        timeoutMs: 30_000,
      });
      return serialize(() => {
        controller.signal.throwIfAborted();
        return library.install(pet, zip);
      });
    });
  });
  const petImportReply = (handler) => (input) => {
    try {
      return { value: handler(input) };
    } catch (error) {
      return { error: error instanceof Error ? error.message.slice(0, 240) : "Could not import the pet" };
    }
  };
  ctx.handle("beginPetImport", petImportReply((input) => {
    assertPetJobIdle();
    return uploads.start(input);
  }));
  ctx.handle("uploadPetChunk", petImportReply(uploads.append));
  ctx.handle("cancelPetImport", uploads.cancel);
  ctx.handle("finishPetImport", petImportReply(({ id } = {}) => {
    assertPetJobIdle();
    const parsed = uploads.finish(id);
    return startPetJob("import", "", async () => {
      const pet = await parsed;
      return serialize(() => {
        controller.signal.throwIfAborted();
        return library.installLocal(pet);
      });
    });
  }));
  ctx.handle("sprite", async ({ key, digest, offset = 0 } = {}) => {
    if (
      typeof key !== "string" ||
      !Number.isInteger(offset) ||
      offset < 0 ||
      offset > 8 * 1024 * 1024
    )
      throw new Error("Invalid sprite request");
    if (digest !== undefined && digest !== library.get(key)?.digest)
      throw new Error("The pet changed while loading; try again");
    const bytes = await library.sprite(key);
    return {
      data: bytes.subarray(offset, offset + 512 * 1024).toString("base64"),
      total: bytes.length,
    };
  });
  ctx.handle("remove", async ({ key } = {}) => {
    assertPetJobIdle();
    if (typeof key !== "string" || !library.get(key)) throw new Error("Pet is not installed");
    if (isBuiltinPetKey(key)) throw new Error("The built-in pet cannot be removed");
    if (values.selectedKey === key) await configure({ selectedKey: DEFAULT_PET_KEY });
    await serialize(() => library.remove(key));
    return snapshot();
  });
  void refresh().catch(() => undefined);
  return async () => {
    closed = true;
    settlePendingOpen(false);
    controller.abort();
    uploads.clear();
    clearTimeout(timer);
    sizePreview.dispose();
    await ctx.windows?.close();
    await windowServer.close();
  };
}
