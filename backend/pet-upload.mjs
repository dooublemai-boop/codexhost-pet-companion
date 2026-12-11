import { randomUUID } from "node:crypto";
import { readPetArchive, readPetFiles, validatePetFolder } from "./archive.mjs";
import { PET_PACKAGE_LIMIT, PET_UPLOAD_CHUNK } from "../shared/pet-package.mjs";

const IDLE_TIMEOUT = 60_000;

export function createPetUpload() {
  let upload;
  let timer;
  const clear = () => {
    clearTimeout(timer);
    upload = undefined;
  };
  const keepAlive = () => {
    clearTimeout(timer);
    timer = setTimeout(clear, IDLE_TIMEOUT);
    timer.unref();
  };
  const current = (id) => {
    if (!upload || id !== upload.id) throw new Error("Pet upload expired. Choose the files again.");
    return upload;
  };
  return {
    start({ size, files } = {}) {
      if (upload) throw new Error("A local pet upload is already in progress");
      if (!Number.isInteger(size) || size <= 0 || size > PET_PACKAGE_LIMIT)
        throw new Error("A pet package must be between 1 byte and 16 MiB");
      if (files !== undefined && (!Array.isArray(files) || validatePetFolder(files) !== size))
        throw new Error("Invalid pet folder size");
      upload = { id: randomUUID(), data: Buffer.alloc(size), files, offset: 0 };
      keepAlive();
      return upload.id;
    },
    append({ id, offset, data } = {}) {
      const item = current(id);
      const expected = Math.min(PET_UPLOAD_CHUNK, item.data.length - item.offset);
      if (
        offset !== item.offset || expected === 0 || typeof data !== "string" ||
        data.length !== Math.ceil(expected / 3) * 4
      ) throw new Error("Invalid pet upload chunk");
      const bytes = Buffer.from(data, "base64");
      if (bytes.length !== expected || bytes.toString("base64") !== data)
        throw new Error("Invalid pet upload chunk");
      bytes.copy(item.data, offset);
      item.offset += bytes.length;
      keepAlive();
      return item.offset;
    },
    finish(id) {
      const item = current(id);
      if (item.offset !== item.data.length) throw new Error("The pet upload is incomplete");
      clear();
      if (!item.files) return readPetArchive(item.data);
      let offset = 0;
      const files = new Map();
      for (const { name, size } of item.files) {
        files.set(name, item.data.subarray(offset, offset + size));
        offset += size;
      }
      return readPetFiles(files);
    },
    cancel({ id } = {}) {
      if (upload?.id === id) clear();
      return null;
    },
    clear,
  };
}
