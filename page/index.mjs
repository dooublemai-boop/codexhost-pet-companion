import { createSprite, petState, spriteBlob, previewThumbnail } from "../shared/sprite.mjs";
import { translate } from "./strings.mjs";
import { createSizeSlider } from "../shared/size-slider.mjs";
import { createResultEvents, mergeResults } from "../shared/result-events.mjs";
import { isPetPackageFile, PET_FILE_COUNT_LIMIT, PET_PACKAGE_LIMIT, PET_UPLOAD_CHUNK } from "../shared/pet-package.mjs";

export function mount(root, api) {
  const doc = root.ownerDocument;
  const controller = new AbortController();
  const signal = controller.signal;
  let locale = api.locale;
  const message = (key) => translate(locale, key);
  root.innerHTML = `<section class="pet-app">
    <header class="hero"><div><p class="eyebrow">CODEXHOST / COMPANION</p><h1 data-label="title"></h1><p class="intro" data-label="subtitle"></p></div></header>
    <div class="notice" role="status" hidden></div>
    <section class="current panel"><div class="current-copy"><p class="eyebrow" data-label="current"></p><h2 class="current-name"></h2><p class="current-meta"></p><div class="activity"><span class="state-chip"></span><span class="counts"></span></div><div class="current-actions"><button class="ack secondary" data-label="acknowledge"></button><button class="clear quiet" data-label="clear"></button></div></div><div class="current-preview"><div class="orbit"></div><canvas hidden></canvas><span class="empty-art" aria-hidden="true">✧</span></div></section>
    <section class="preferences panel"><div class="section-head"><h2 data-label="preferencesTitle"></h2></div><label class="setting"><span><strong data-label="desktop"></strong><small data-label="desktopHint"></small></span><input class="desktop-visible" type="checkbox"></label><p class="native-unavailable" data-label="noNative" hidden></p><label class="setting"><span><strong data-label="favicon"></strong><small data-label="faviconHint"></small></span><input class="favicon-visible" type="checkbox"></label><label class="setting"><span><strong data-label="hover"></strong><small data-label="hoverHint"></small></span><input class="hover-expand" type="checkbox"></label><label class="setting"><span><strong data-label="bubble"></strong></span><input class="show-status" type="checkbox"></label><label class="setting"><span><strong data-label="lock"></strong><small data-label="lockHint"></small></span><input class="lock-position" type="checkbox"></label><label class="setting size-setting"><strong data-label="size"></strong><input class="size" type="range" min="120" max="260" step="4"><output class="size-value"></output></label><p class="window-error" role="status" hidden></p></section>
    <section class="library-section">
      <div class="section-head"><div><p class="eyebrow" data-label="library"></p><h2 data-label="libraryTitle"></h2></div><span class="library-count"></span></div>
      <div class="import-tools">
        <button type="button" class="import-zip secondary" data-label="importZip" aria-describedby="pet-import-hint"></button>
        <button type="button" class="import-folder secondary" data-label="importFolder" aria-describedby="pet-import-hint"></button>
        <input class="pet-zip" type="file" accept=".zip,application/zip" hidden>
        <input class="pet-folder" type="file" webkitdirectory multiple hidden>
        <small id="pet-import-hint" data-label="importHint"></small>
      </div>
      <p class="import-message" role="status" hidden></p>
      <div class="library-grid"></div>
    </section>
    <section class="market-section"><div class="section-head"><div><p class="eyebrow" data-label="market"></p><h2 data-label="marketTitle"></h2></div><button class="refresh quiet" data-label="refresh"></button></div><form class="market-tools"><select class="market-select"><option value="codex-pets">Codex Pets</option><option value="petdex">Petdex</option><option value="codexpets">CodexPets.net</option></select><input class="search" type="search" maxlength="160"><button type="submit" data-label="search"></button></form>
      <details class="market-proxy">
        <summary data-label="proxyTitle"></summary>
        <form class="proxy-form">
          <input class="proxy-address" type="text" inputmode="url" maxlength="2048" placeholder="http://127.0.0.1:7890" aria-describedby="pet-proxy-hint" autocomplete="off" spellcheck="false">
          <button type="submit" class="secondary" data-label="proxySave"></button>
        </form>
        <small id="pet-proxy-hint" data-label="proxyHint"></small>
        <p class="proxy-message" role="status" hidden></p>
      </details>
      <div class="market-message" role="status"></div><div class="market-grid"></div><div class="pager"><button class="previous secondary" data-label="previous"></button><span class="page-label"></span><button class="next secondary" data-label="next"></button></div></section>
    <footer><span data-label="downloaded"></span><div><a href="https://codex-pets.net/" target="_blank" rel="noreferrer">Codex Pets ↗</a><a href="https://petdex.dev/" target="_blank" rel="noreferrer">Petdex ↗</a><a href="https://codexpets.net/gallery" target="_blank" rel="noreferrer">CodexPets.net ↗</a></div></footer>
  </section>`;
  const query = (selector) => root.querySelector(selector);
  const on = (selector, event, listener) =>
    query(selector).addEventListener(event, listener, { signal });
  const element = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const call = async (method, params) => {
    signal.throwIfAborted();
    const result = await api.backend.invoke(method, params);
    signal.throwIfAborted();
    return result;
  };
  const operationError = (error) =>
    error?.message === "Extension backend could not complete the call"
      ? message("backendCallFailed")
      : error?.message || message("unavailable");
  const petImportValue = (reply) => {
    if (reply.error) throw new Error(reply.error);
    return reply.value;
  };
  const setInlineStatus = (selector, text, error = false) => {
    if (signal.aborted) return;
    const node = query(selector);
    node.textContent = text;
    node.hidden = !text;
    node.dataset.error = String(error);
  };
  const show = (text, error) => setInlineStatus(".notice", text, error);
  const showImport = (text, error) => setInlineStatus(".import-message", text, error);
  const showProxy = (text, error) => setInlineStatus(".proxy-message", text, error);
  const run = (operation) =>
    void Promise.resolve()
      .then(operation)
      .catch((error) => {
        if (!signal.aborted) show(error?.message || message("unavailable"), true);
      });
  const sizeSlider = createSizeSlider({
    input: query(".size"),
    output: query(".size-value"),
    signal,
    preview: (input) => api.backend.invoke("previewSize", input),
    commit: async (size, sizeRequest) => {
      const result = await api.backend.invoke("configure", { size, sizeRequest });
      return result.sizeState;
    },
    onError: (error) => show(error?.message || message("unavailable"), true),
  });
  let snapshot;
  const resultEvents = createResultEvents();
  let resultPet, pendingResult;
  let seen = { epoch: "", revision: 0 };
  try {
    seen = JSON.parse(sessionStorage.getItem("cx-pet-notifications") ?? "null") ?? seen;
  } catch {
    seen = { epoch: "", revision: 0 };
  }
  let sprite,
    spriteUrl,
    spriteIdentity = "",
    spriteGeneration = 0;
  let petHovered = false;
  const petName = (pet) => pet?.renderer === "otter"
    ? message("otterName")
    : pet?.renderer === "otter-maid" ? message("maidName") : pet?.name ?? message("noPet");
  const updateSpriteState = () => {
    if (!sprite) return;
    sprite.setState(petState(snapshot?.activity, seen).status, {
      running: snapshot?.activity?.running ?? 0,
      hover: petHovered,
      ...(pendingResult ? { result: pendingResult } : {}),
    });
    pendingResult = undefined;
  };
  const hoverPet = (value) => {
    petHovered = value;
    updateSpriteState();
  };
  on(".current-preview canvas", "pointerenter", (event) => {
    if (event.pointerType === "mouse") hoverPet(true);
  });
  on(".current-preview canvas", "pointerleave", () => hoverPet(false));
  on(".current-preview canvas", "pointercancel", () => hoverPet(false));
  doc.defaultView?.addEventListener("blur", () => hoverPet(false), { signal });
  const proxyInput = query(".proxy-address");
  const importButtons = [query(".import-zip"), query(".import-folder")];
  let uploading = false;
  const updateImportButtons = () => {
    for (const button of importButtons) button.disabled = uploading || snapshot?.job?.state === "working";
  };
  let poll,
    libraryFingerprint = "",
    searchGeneration = 0,
    page = 1,
    hasMore = false,
    lastJob = "";
  let libraryEvents = new AbortController(),
    marketEvents = new AbortController();
  const previewCache = new Map();
  const previewQueue = [];
  let previewWorkers = 0;
  const labels = () => {
    for (const node of root.querySelectorAll("[data-label]"))
      node.textContent = message(node.dataset.label);
    query(".search").placeholder = message("searchPlaceholder");
    query(".search").setAttribute("aria-label", message("search"));
    query(".market-select").setAttribute("aria-label", message("marketLabel"));
    query(".proxy-address").setAttribute("aria-label", message("proxyTitle"));
  };
  const loadPreview = async (image, pet) => {
    try {
      const cacheKey = pet.digest ?? pet.key;
      let data = previewCache.get(cacheKey);
      if (!data) {
        if (pet.digest) {
          const blob = await spriteBlob(api, pet, signal);
          const url = URL.createObjectURL(blob);
          try {
            const renderer = await createSprite(
              doc.createElement("canvas"),
              url,
              signal,
              pet.renderer,
            );
            data = renderer.thumbnail();
            renderer.dispose();
          } finally {
            URL.revokeObjectURL(url);
          }
        } else {
          data = await previewThumbnail(api, pet, signal);
        }
        if (data) previewCache.set(cacheKey, data);
        if (previewCache.size > 80) previewCache.delete(previewCache.keys().next().value);
      }
      if (data && !signal.aborted && image.isConnected) image.src = data;
    } catch {
      return;
    }
  };
  const enqueuePreview = (image, pet) => {
    previewQueue.push({ image, pet });
    if (previewWorkers >= 3) return;
    previewWorkers++;
    void (async () => {
      try {
        while (!signal.aborted && previewQueue.length) {
          const next = previewQueue.shift();
          if (next.image.isConnected) await loadPreview(next.image, next.pet);
        }
      } finally {
        previewWorkers--;
      }
    })();
  };
  const attribution = (pet, events) => {
    const details = element("details", "attribution");
    details.append(
      element("summary", "", message("attribution")),
      element("p", "", `${message("creator")}: ${pet.author || message("unknown")}`),
    );
    details.append(element("p", "", pet.license || message(pet.market === "local" ? "noLocalLicense" : "noLicense")));
    if (pet.sourceUrl) {
      const link = element("a", "", `${message("source")} ↗`);
      link.href = pet.sourceUrl;
      link.target = "_blank";
      link.rel = "noreferrer";
      details.append(link);
    }
    if (pet.digest)
      details.addEventListener(
        "toggle",
        () => {
          if (!details.open || details.dataset.loaded) return;
          details.dataset.loaded = "true";
          run(async () => {
            const info = await call("details", { key: pet.key });
            for (const license of info.licenses)
              details.append(element("pre", "", `${license.name}\n${license.text}`));
          });
        },
        { signal: events },
      );
    return details;
  };
  const renderLibrary = () => {
    libraryEvents.abort();
    libraryEvents = new AbortController();
    const list = query(".library-grid");
    list.replaceChildren();
    query(".library-count").textContent =
      `${snapshot.pets.filter((pet) => !pet.builtin).length} / 64`;
    if (!snapshot.pets.length) {
      list.append(element("p", "empty", message("noLibrary")));
      return;
    }
    for (const pet of snapshot.pets) {
      const active = pet.key === snapshot.selected?.key;
      const card = element("article", `pet-card${active ? " selected" : ""}`);
      const image = element("img");
      image.alt = petName(pet);
      const art = element("div", "card-art");
      art.append(image);
      card.append(
        art,
        element("h3", "", petName(pet)),
        element("small", "", pet.author || message("unknown")),
      );
      const actions = element("div", "card-actions");
      const use = element(
        "button",
        active ? "secondary" : "",
        message(active ? "selected" : "use"),
      );
      use.disabled = active;
      use.addEventListener(
        "click",
        () =>
          run(async () => {
            await call("configure", { selectedKey: pet.key });
            await refreshStatus();
          }),
        { signal: libraryEvents.signal },
      );
      const remove = element("button", "quiet", message("remove"));
      remove.hidden = pet.builtin === true;
      remove.addEventListener(
        "click",
        () =>
          run(async () => {
            await call("remove", { key: pet.key });
            show(message("removed"));
            await refreshStatus();
          }),
        { signal: libraryEvents.signal },
      );
      actions.append(use, remove);
      if (pet.builtin) actions.append(element("small", "", message("builtin")));
      card.append(actions, attribution(pet, libraryEvents.signal));
      list.append(card);
      enqueuePreview(image, pet);
    }
  };
  const loadCurrent = async (pet) => {
    const generation = ++spriteGeneration;
    sprite?.dispose();
    sprite = undefined;
    if (spriteUrl) URL.revokeObjectURL(spriteUrl);
    spriteUrl = undefined;
    query("canvas").hidden = true;
    query(".empty-art").hidden = Boolean(pet);
    if (!pet) return;
    try {
      const blob = await spriteBlob(api, pet, signal);
      if (signal.aborted || generation !== spriteGeneration) return;
      const url = URL.createObjectURL(blob);
      const next = await createSprite(query("canvas"), url, signal, pet.renderer);
      if (signal.aborted || generation !== spriteGeneration) {
        next.dispose();
        URL.revokeObjectURL(url);
        return;
      }
      sprite = next;
      spriteUrl = url;
      query("canvas").hidden = false;
      updateSpriteState();
    } catch (error) {
      if (!signal.aborted) {
        spriteIdentity = "";
        show(error.message, true);
      }
    }
  };
  const renderStatus = () => {
    const pet = snapshot.selected;
    const { status, unread } = petState(snapshot.activity, seen);
    query(".current-name").textContent = petName(pet);
    query(".current-meta").textContent = pet
      ? `${pet.author || message("unknown")} · ${pet.market === "local" ? message("localPet") : pet.market}`
      : message("noPetDetail");
    query(".state-chip").textContent = message(status);
    query(".state-chip").dataset.state = status;
    query(".counts").textContent =
      `${snapshot.activity.running} ${message("running")} · ${snapshot.activity.waiting} ${message("awaiting")} · ${unread.length} ${message("unread")}`;
    query(".ack").disabled = !unread.length;
    query(".clear").disabled = !pet || pet.renderer === "otter";
    if ((pet?.digest ?? "") !== spriteIdentity) {
      spriteIdentity = pet?.digest ?? "";
      void loadCurrent(pet);
    }
    updateSpriteState();
    query(".desktop-visible").checked = snapshot.settings.desktopVisible !== false;
    query(".desktop-visible").disabled = !snapshot.capabilities.windows;
    query(".native-unavailable").hidden = snapshot.capabilities.windows;
    query(".favicon-visible").checked = snapshot.settings.faviconNotifications !== false;
    query(".hover-expand").checked = snapshot.settings.hoverExpand !== false;
    query(".show-status").checked = snapshot.settings.showStatus !== false;
    query(".lock-position").checked = snapshot.settings.lockPosition === true;
    const size = snapshot.settings.size ?? 192;
    sizeSlider.accept(
      snapshot.sizeState ?? {
        size,
        committedSize: size,
        revision: 0,
        committedRevision: 0,
      },
    );
    query(".window-error").textContent = snapshot.windowError;
    query(".window-error").hidden = !snapshot.windowError;
    const savedProxy = snapshot.settings.marketProxy ?? "";
    const editedProxy = proxyInput.value !== proxyInput.defaultValue;
    proxyInput.defaultValue = savedProxy;
    if (!editedProxy) proxyInput.value = savedProxy;
    updateImportButtons();
    const fingerprint = JSON.stringify([
      snapshot.pets.map((value) => [value.key, value.digest, value.installedAt]),
      pet?.key,
      locale,
    ]);
    if (fingerprint !== libraryFingerprint) {
      libraryFingerprint = fingerprint;
      renderLibrary();
    }
    const job = snapshot.job;
    if (job) {
      const importing = job.kind === "import";
      const notify = importing ? showImport : show;
      const identity = `${job.id}:${job.state}:${locale}`;
      if (identity !== lastJob) {
        const failed = job.state === "failed";
        const label = job.state === "working"
          ? (importing ? "importing" : "downloading")
          : (importing ? "imported" : "adopted");
        notify(failed ? job.error : message(label), failed);
        lastJob = identity;
      }
    }
  };
  async function refreshStatus() {
    snapshot = await call("status");
    if (resultPet !== snapshot.selected?.digest || pendingResult?.epoch !== snapshot.activity.epoch)
      pendingResult = undefined;
    resultPet = snapshot.selected?.digest;
    const result = resultEvents.read(snapshot.activity);
    if (snapshot.selected?.renderer === "otter-maid" && result)
      pendingResult = mergeResults(pendingResult, result);
    renderStatus();
  }
  const pollStatus = async () => {
    try {
      await refreshStatus();
    } catch {
      if (!signal.aborted) show(message("unavailable"), true);
    }
    if (!signal.aborted) poll = setTimeout(pollStatus, 2500);
  };
  const search = async () => {
    const generation = ++searchGeneration;
    const statusMessage = query(".market-message");
    statusMessage.replaceChildren(element("p", "", message("loading")));
    query(".previous").disabled = true;
    query(".next").disabled = true;
    try {
      const result = await call("search", {
        market: query(".market-select").value,
        query: query(".search").value,
        page,
      });
      if (generation !== searchGeneration) return;
      if (result.error)
        throw new Error(result.error === "Market request timed out" ? message("marketTimeout") : result.error);
      hasMore = result.hasMore;
      marketEvents.abort();
      marketEvents = new AbortController();
      const grid = query(".market-grid");
      grid.replaceChildren();
      statusMessage.replaceChildren();
      if (!result.pets.length) statusMessage.append(element("p", "", message("empty")));
      for (const pet of result.pets) {
        const card = element("article", "market-card");
        const image = element("img");
        image.alt = pet.name;
        image.loading = "lazy";
        const art = element("div", "card-art");
        art.append(image);
        card.append(
          art,
          element("h3", "", pet.name),
          element("small", "", pet.author || message("unknown")),
          element("p", "description", pet.description),
        );
        const adopt = element("button", "", message("adopt"));
        adopt.addEventListener(
          "click",
          () =>
            run(async () => {
              adopt.disabled = true;
              try {
                await call("install", { key: pet.key });
                show(message("downloading"));
              } finally {
                if (!signal.aborted) adopt.disabled = false;
              }
            }),
          { signal: marketEvents.signal },
        );
        card.append(adopt, attribution(pet, marketEvents.signal));
        grid.append(card);
      }
      const images = [...grid.querySelectorAll("img")];
      images.forEach((image, position) => enqueuePreview(image, result.pets[position]));
      query(".page-label").textContent = `${message("page")} ${page}`;
      query(".previous").disabled = page <= 1;
      query(".next").disabled = !hasMore;
    } catch (error) {
      if (signal.aborted || generation !== searchGeneration) return;
      statusMessage.replaceChildren(
        element("p", "error", `${message("offline")} ${error.message ?? ""}`),
      );
      const retry = element("button", "secondary", message("retry"));
      retry.addEventListener("click", () => void search(), { signal });
      statusMessage.append(retry);
    }
  };
  const importPet = async (input, folder) => {
    const chosen = [...input.files];
    input.value = "";
    if (!chosen.length || uploading) return;
    uploading = true;
    updateImportButtons();
    showImport(message("importing"));
    let id;
    try {
      const entries = chosen.map((file) => ({
        name: folder ? file.webkitRelativePath.split("/").slice(1).join("/") : file.name,
        file,
      })).filter(({ name }) => !folder || isPetPackageFile(name));
      if (folder && !entries.some(({ name }) => /(?:^|\/)pet\.json$/iu.test(name)))
        throw new Error(message("missingPetManifest"));
      if (entries.length > PET_FILE_COUNT_LIMIT)
        throw new Error(message("tooManyPetFiles"));
      const size = entries.reduce((total, { file }) => total + file.size, 0);
      if (!size || size > PET_PACKAGE_LIMIT) throw new Error(message("invalidPetSize"));
      const bundle = folder ? new Blob(entries.map(({ file }) => file)) : entries[0].file;
      id = petImportValue(await api.backend.invoke("beginPetImport", {
        size,
        ...(folder ? { files: entries.map(({ name, file }) => ({ name, size: file.size })) } : {}),
      }));
      for (let offset = 0; offset < size; offset += PET_UPLOAD_CHUNK) {
        signal.throwIfAborted();
        const part = new Uint8Array(await bundle.slice(offset, offset + PET_UPLOAD_CHUNK).arrayBuffer());
        let binary = "";
        for (const byte of part) binary += String.fromCharCode(byte);
        petImportValue(await call("uploadPetChunk", { id, offset, data: btoa(binary) }));
      }
      petImportValue(await call("finishPetImport", { id }));
      id = undefined;
      await refreshStatus();
    } catch (error) {
      showImport(operationError(error), true);
    } finally {
      if (id) void api.backend.invoke("cancelPetImport", { id }).catch(() => undefined);
      uploading = false;
      if (!signal.aborted) updateImportButtons();
    }
  };
  on(".import-zip", "click", () => query(".pet-zip").click());
  on(".import-folder", "click", () => query(".pet-folder").click());
  on(".pet-zip", "change", (event) => void importPet(event.target, false));
  on(".pet-folder", "change", (event) => void importPet(event.target, true));
  on(".proxy-form", "submit", (event) => {
    event.preventDefault();
    const button = query(".proxy-form button");
    button.disabled = true;
    const address = proxyInput.value;
    void call("saveMarketProxy", { address }).then((result) => {
      if (result.error) throw new Error(message(result.error));
      if (proxyInput.value === address) proxyInput.value = result.address;
      proxyInput.defaultValue = result.address;
      showProxy(message("proxySaved"));
      page = 1;
      void search();
    }).catch((error) => {
      showProxy(operationError(error), true);
    }).finally(() => {
      button.disabled = false;
    });
  });
  on(".market-tools", "submit", (event) => {
    event.preventDefault();
    page = 1;
    void search();
  });
  on(".market-select", "change", () => {
    page = 1;
    void search();
  });
  on(".refresh", "click", () => void search());
  on(".previous", "click", () => {
    page = Math.max(1, page - 1);
    void search();
  });
  on(".next", "click", () => {
    if (hasMore) {
      page++;
      void search();
    }
  });
  on(".clear", "click", () =>
    run(async () => {
      await call("configure", { selectedKey: "" });
      await refreshStatus();
    }),
  );
  on(".ack", "click", () =>
    run(async () => {
      const displayed = { epoch: snapshot.activity.epoch, revision: snapshot.activity.revision };
      if (api.hostTarget === "desktop") await call("acknowledge", displayed);
      seen = displayed;
      try {
        sessionStorage.setItem("cx-pet-notifications", JSON.stringify(seen));
      } catch {
        seen = { ...seen };
      }
      doc.dispatchEvent(new CustomEvent("cx-pet-ack", { detail: seen }));
      show(message("read"));
      renderStatus();
    }),
  );
  for (const [selector, key] of [
    [".desktop-visible", "desktopVisible"],
    [".favicon-visible", "faviconNotifications"],
    [".hover-expand", "hoverExpand"],
    [".show-status", "showStatus"],
    [".lock-position", "lockPosition"],
  ])
    on(selector, "change", (event) =>
      run(async () => {
        await call("configure", { [key]: event.target.checked });
        await refreshStatus();
      }),
    );
  const stopLocale = api.onLocaleChange?.((next) => {
    locale = next;
    labels();
    libraryFingerprint = "";
    if (snapshot) renderStatus();
    void search();
  });
  const dispose = () => {
    if (signal.aborted) return;
    sizeSlider.dispose();
    controller.abort();
    libraryEvents.abort();
    marketEvents.abort();
    clearTimeout(poll);
    spriteGeneration++;
    sprite?.dispose();
    if (spriteUrl) URL.revokeObjectURL(spriteUrl);
    stopLocale?.();
    root.replaceChildren();
  };
  api.signal.addEventListener("abort", dispose, { once: true });
  labels();
  run(pollStatus);
  void search();
  return () => {
    api.signal.removeEventListener("abort", dispose);
    dispose();
  };
}
