export const PET_PACKAGE_LIMIT = 16 * 1024 * 1024;
export const PET_FILE_LIMIT = 8 * 1024 * 1024;
export const PET_FILE_COUNT_LIMIT = 256;
export const PET_UPLOAD_CHUNK = 256 * 1024;

export function isPetPackageFile(name) {
  return /(?:\.json|\.png|\.webp|\.txt|\.md|(?:^|\/)(?:licen[cs]e|copying|notice)(?:\.[^/]+)?)$/iu.test(name);
}
