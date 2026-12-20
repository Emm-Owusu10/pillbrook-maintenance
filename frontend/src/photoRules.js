// What the screens check about a chosen photo before sending it. The server checks everything again,
// by looking at what the file really is; this only saves people a slow upload that is certain to fail.
export const PHOTO_LIMITS = {
  maxPhotos: 2,
  maxBytes: 10 * 1024 * 1024, // 10 MB
  accept: "image/jpeg,image/png,image/webp", // phones convert other formats (such as HEIC) to JPEG when asked for these
  windowMinutes: 15, // how long after sending a report its photos can be added or removed
};

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

// Returns a problem in plain words, or an empty string if the file looks usable.
export function checkPhotoFile(file) {
  if (!file || file.size === 0) return "That file is empty.";
  // Some phones report no type at all; the server decides for those.
  if (file.type && !ALLOWED_TYPES.includes(file.type)) {
    return "This kind of file cannot be used. Please choose a JPEG, PNG or WebP picture.";
  }
  if (file.size > PHOTO_LIMITS.maxBytes) return "That photo is larger than 10 MB.";
  return "";
}