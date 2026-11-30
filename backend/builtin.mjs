import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

export const DEFAULT_PET_KEY = "builtin:codexhost-otter";
export const MAID_PET_KEY = "builtin:codexhost-otter-maid";

export const isBuiltinPetKey = (key) => typeof key === "string" && key.startsWith("builtin:");

const definitions = [
  {
    file: "codexhost-otter.svg",
    metadata: {
      key: DEFAULT_PET_KEY,
      id: "codexhost-otter",
      name: "CodexHost Otter",
      author: "CodexHost contributors",
      sourceUrl: "https://github.com/BytePioneer-AI/codex-host",
      license: "LGPL-3.0-only",
      renderer: "otter",
      mime: "image/svg+xml",
    },
  },
  {
    file: "otter-maid-scenes.webp",
    metadata: {
      key: MAID_PET_KEY,
      id: "codexhost-otter-maid",
      name: "Otter Maid",
      author: "dooublemai-boop (AI-assisted artwork)",
      sourceUrl: "",
      license: "Project artwork; no separate artwork license declared",
      renderer: "otter-maid",
      mime: "image/webp",
    },
  },
];

export async function loadBuiltinPets() {
  return Promise.all(definitions.map(async ({ file, metadata }) => {
    const image = await readFile(new URL(`../assets/${file}`, import.meta.url));
    return {
      image,
      pet: {
        ...metadata,
        market: "CodexHost",
        builtin: true,
        bytes: image.length,
        digest: createHash("sha256").update(image).digest("hex"),
        manifest: { id: metadata.id, displayName: metadata.name },
        licenses: [],
      },
    };
  }));
}
