import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";
import { mount } from "../page/index.mjs";

const cleanup = [];
afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose();
  vi.unstubAllGlobals();
});

const mountPage = (locale, windows = true) => {
  const dom = new JSDOM("<main></main>", { url: "https://example.test/" });
  cleanup.push(() => dom.window.close());
  vi.stubGlobal("AbortController", dom.window.AbortController);
  vi.stubGlobal("sessionStorage", dom.window.sessionStorage);
  const signalController = new AbortController();
  const localeListeners = new Set();
  const snapshot = {
    selected: null,
    activity: { epoch: "test", revision: 0, running: 0, waiting: 0, notifications: [] },
    settings: { size: 192 },
    capabilities: { windows },
    pets: [],
    windowError: "",
  };
  const invoke = vi.fn(async (method, params) => {
    if (method === "status") return structuredClone(snapshot);
    if (method === "search") return { hasMore: false, pets: [] };
    if (method === "configure") {
      Object.assign(snapshot.settings, params);
      return structuredClone(snapshot.settings);
    }
    throw new Error(`Unexpected backend method: ${method}`);
  });
  const root = dom.window.document.querySelector("main");
  const dispose = mount(root, {
    locale,
    hostTarget: "web",
    signal: signalController.signal,
    backend: { invoke },
    onLocaleChange: (listener) => {
      localeListeners.add(listener);
      return () => localeListeners.delete(listener);
    },
  });
  cleanup.push(dispose);
  return { dom, root, invoke, localeListeners, dispose };
};

it("renders preferences immediately below the companion with no header toggle", async () => {
  const { dom, root, invoke } = mountPage("en-US");
  const preferences = root.querySelector(".preferences");

  expect(root.querySelector(".hero button")).toBeNull();
  expect(root.querySelector(".preferences-button")).toBeNull();
  expect(preferences.hidden).toBe(false);
  expect(dom.window.getComputedStyle(preferences).display).not.toBe("none");
  expect(root.querySelector(".current").nextElementSibling).toBe(preferences);
  expect(preferences.nextElementSibling).toBe(root.querySelector(".library-section"));
  expect([...preferences.querySelectorAll("input")].map((input) => input.className)).toEqual([
    "desktop-visible",
    "favicon-visible",
    "hover-expand",
    "show-status",
    "lock-position",
    "size",
  ]);
  expect(root.querySelector(".preferences h2").textContent).toBe("Make yourself at home");
  await vi.waitFor(() => expect(root.querySelector(".size-value").textContent).toBe("192px"));
  expect(preferences.hidden).toBe(false);

  const favicon = preferences.querySelector(".favicon-visible");
  expect(favicon.checked).toBe(true);
  favicon.click();
  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("configure", { faviconNotifications: false }),
  );
  expect(favicon.checked).toBe(false);
  expect(preferences.hidden).toBe(false);
});

it("preserves locale changes and unavailable-native feedback in the visible panel", async () => {
  const { root, localeListeners, dispose } = mountPage("zh-CN", false);
  const heading = root.querySelector(".preferences h2");
  expect(heading.textContent).toBe("让陪伴刚刚好");
  await vi.waitFor(() => expect(root.querySelector(".desktop-visible").disabled).toBe(true));
  expect(root.querySelector(".native-unavailable").hidden).toBe(false);

  for (const listener of localeListeners) listener("en-US");
  expect(heading.textContent).toBe("Make yourself at home");
  expect(root.querySelector(".preferences").hidden).toBe(false);
  expect(root.querySelector(".desktop-visible").disabled).toBe(true);
  expect(root.querySelector(".native-unavailable").hidden).toBe(false);

  dispose();
  expect(localeListeners.size).toBe(0);
  expect(root.childElementCount).toBe(0);
});
