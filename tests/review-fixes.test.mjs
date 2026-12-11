import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { createLibrary } from "../backend/library.mjs";
import { readPetArchive } from "../backend/archive.mjs";
import { readGallery } from "../backend/gallery.mjs";
import { searchMarket } from "../backend/markets.mjs";
import { marketUrl } from "../backend/network.mjs";
import { activate } from "../backend/index.mjs";
import { makeZip, pngAtlas } from "./fixtures/archive.mjs";

const cleanup = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const close of cleanup.splice(0).reverse()) await close();
});
const temporary = async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "pet-review-"));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  return directory;
};
const png = pngAtlas();
const archive = ({ sprite = png, name = "atlas.png", license = "Permission", version = 1 } = {}) =>
  makeZip([
    { name: "pet.json", data: JSON.stringify({ spritesheetPath: name, spriteVersionNumber: version }) },
    { name, data: sprite, deflate: true },
    { name: "NOTICE.txt", data: license },
  ]);
const galleryPet = (slug) => ({
  slug, name: slug, spritesheetUrl: `https://codexpets.net/${slug}.png`,
  detailHref: `/pets/${slug}`, downloadHref: `/api/pets/${slug}/download`,
});
const gallery = (pets) =>
  `<script>self.__next_f.push(${JSON.stringify([1, `1:${JSON.stringify(pets.map((pet) => ({ pet })))}\n`])})</script>`;

it("rejects escaped records above the recovery limit before writing either file", async () => {
  const directory = await temporary();
  const library = await createLibrary(directory);
  await expect(library.install({ key: "petdex:oversized", name: "Oversized" }, archive({ license: "\0".repeat(60_000) }))).rejects.toThrow(/record.*256 KiB/iu);
  expect(await readdir(path.join(directory, "pets"))).toEqual([]);
  expect((await createLibrary(directory)).list().filter((pet) => !pet.builtin)).toHaveLength(0);
});

it("recovers valid records after more than 256 unrelated files", async () => {
  const directory = await temporary();
  const library = await createLibrary(directory);
  const record = await library.install({ key: "petdex:recover", name: "Recover" }, archive());
  await Promise.all(Array.from({ length: 270 }, (_, index) => writeFile(path.join(directory, "pets", `000-${index}.tmp`), "")));
  expect((await createLibrary(directory)).get(record.key)).toMatchObject({ key: record.key });
});

it("reports a removed record as removed even if orphaned atlas cleanup is refused", async () => {
  const directory = await temporary();
  const library = await createLibrary(directory);
  const record = await library.install({ key: "petdex:remove", name: "Remove" }, archive());
  const sprite = path.join(directory, "pets", `${record.digest}.sprite`);
  await rm(sprite);
  await mkdir(sprite);
  await writeFile(path.join(sprite, "occupied"), "");
  await expect(library.remove(record.key)).resolves.toBeUndefined();
  expect(library.get(record.key)).toBeUndefined();
  expect((await createLibrary(directory)).get(record.key)).toBeUndefined();
});

it("keeps sprite bytes out of licenses and matches only license basenames", async () => {
  const zip = makeZip([
    { name: "pet.json", data: JSON.stringify({ spritesheetPath: "notice.png" }) },
    { name: "notice.png", data: png },
    { name: "LICENSE", data: "Permission" },
    { name: "NOTICE.txt", data: "Attribution" },
    { name: "licensed-art/metadata.json", data: "{}" },
  ]);
  const result = await readPetArchive(zip);
  expect(result.licenses.map((item) => item.name)).toEqual(["LICENSE", "NOTICE.txt"]);
});

it.each([undefined, null, "", "   ", 42])("rejects a missing or blank URL before relative resolution: %j", (value) => {
  expect(() => marketUrl(value, "https://codexpets.net/")).toThrow(/address/iu);
});

it("preserves supported relative addresses", () => {
  expect(marketUrl("/pets/sample.png", "https://codexpets.net/")).toBe("https://codexpets.net/pets/sample.png");
});

it("ignores non-string tags without losing pets in the same gallery frame", () => {
  const rows = readGallery(gallery([
    { ...galleryPet("first"), tags: ["cute", { toString: null }, 42, "otter"] },
    galleryPet("second"),
  ]));
  expect(rows.map((row) => row.slug)).toEqual(["first", "second"]);
  expect(rows[0].tags).toBe("cute otter");
});

it("calculates local pages and totals from the same valid gallery entries", async () => {
  const pets = Array.from({ length: 12 }, (_, index) => ({ ...galleryPet(`invalid-${index}`), spritesheetUrl: "https://unrelated.example/pet.png" }));
  pets.push(galleryPet("valid"));
  vi.stubEnv("no_proxy", "*");
  vi.stubGlobal("fetch", async () => new Response(gallery(pets)));
  expect(await searchMarket({ market: "codexpets" })).toMatchObject({ total: 1, hasMore: false, pets: [{ id: "valid" }] });
});

it.each([1, 2])("rejects a PNG atlas with valid dimensions but incomplete pixel data (v%i)", async (version) => {
  const truncated = pngAtlas(version).subarray(0, 33);
  await expect(readPetArchive(archive({ sprite: truncated, version }))).rejects.toThrow(/decode/iu);
});

it("keeps an installed pet selected and intact when its replacement image cannot decode", async () => {
  const directory = await temporary();
  const key = "codex-pets:existing";
  const library = await createLibrary(directory);
  const installed = await library.install({ key, name: "Existing" }, archive());
  let settings = { selectedKey: key };
  const handlers = new Map();
  vi.stubEnv("no_proxy", "*");
  vi.stubGlobal("fetch", async (url) =>
    String(url).endsWith("/download")
      ? new Response(archive({ sprite: png.subarray(0, 33) }))
      : Response.json({
          pets: [{ id: "existing", spritesheetUrl: "/atlas.png", downloadUrl: "/api/pets/existing/download" }],
          total: 1, totalPages: 1,
        }),
  );
  cleanup.push(await activate({
    extensionDir: path.resolve("."), dataDir: directory,
    readSettings: async () => settings,
    writeSettings: async (next) => { settings = next; return settings; },
    activity: { read: async () => ({ epoch: "decode", revision: 0, sessions: [], notifications: [] }) },
    handle: (method, handler) => handlers.set(method, handler),
  }));
  await handlers.get("search")({ market: "codex-pets" });
  expect(handlers.get("install")({ key }).state).toBe("working");
  await expect.poll(() => handlers.get("status")().job.state).toBe("failed");
  expect(handlers.get("status")()).toMatchObject({
    selected: { key, digest: installed.digest },
    job: { state: "failed", error: expect.stringMatching(/decode/iu) },
  });
  expect(settings.selectedKey).toBe(key);
  const recovered = await createLibrary(directory);
  expect(recovered.list().filter((pet) => !pet.builtin)).toHaveLength(1);
  expect(await recovered.sprite(key)).toEqual(png);
  expect(await readdir(path.join(directory, "pets"))).toHaveLength(2);
});

it("page acknowledgements preserve unseen revisions, validate input and never move backwards", async () => {
  const directory = await temporary();
  const handlers = new Map();
  let windowUrl;
  let windowOptions;
  const activity = {
    epoch: "review", revision: 2, running: 0, waiting: 0, sessions: [],
    notifications: [{ key: "first", revision: 1 }, { key: "unseen", revision: 2 }],
  };
  cleanup.push(await activate({
    extensionDir: path.resolve("."), dataDir: directory,
    readSettings: async () => ({}), writeSettings: async (values) => values,
    activity: { read: async () => activity },
    windows: { available: true, clickThroughSupported: false, open: async (options) => { windowUrl = options.url; windowOptions = options; }, close: async () => {} },
    handle: (method, handler) => handlers.set(method, handler),
  }));
  await expect.poll(() => windowUrl).toBeTruthy();
  expect(windowOptions).toMatchObject({ width: 360, height: 420 });
  const read = async () => (await (await fetch(new URL("state", windowUrl))).json()).activity.notifications;
  await handlers.get("acknowledge")({ epoch: "review", revision: 1 });
  expect(await read()).toEqual([{ key: "unseen", revision: 2 }]);
  for (const input of [undefined, { epoch: "old", revision: 2 }, { epoch: "review", revision: 3 }, { epoch: "review", revision: 1.5 }])
    expect(() => handlers.get("acknowledge")(input)).toThrow(/Notification state/iu);
  await handlers.get("acknowledge")({ epoch: "review", revision: 2 });
  await handlers.get("acknowledge")({ epoch: "review", revision: 1 });
  expect(await read()).toEqual([]);
});
