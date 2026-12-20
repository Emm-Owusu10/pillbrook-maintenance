import { describe, expect, it } from "vitest";

import { checkPhotoFile, PHOTO_LIMITS } from "./photoRules.js";

const file = (type, size = 1000) => {
  const made = new File(["x"], "photo", { type });
  Object.defineProperty(made, "size", { value: size }); // so a large file needs no large memory
  return made;
};

describe("photo rules", () => {
  it("holds the limits the server holds", () => {
    expect(PHOTO_LIMITS.maxPhotos).toBe(2);
    expect(PHOTO_LIMITS.maxBytes).toBe(10 * 1024 * 1024);
    expect(PHOTO_LIMITS.windowMinutes).toBe(15);
    expect(PHOTO_LIMITS.accept).toBe("image/jpeg,image/png,image/webp");
  });

  it("accepts JPEG, PNG and WebP up to ten megabytes", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp"]) {
      expect(checkPhotoFile(file(type))).toBe("");
      expect(checkPhotoFile(file(type, PHOTO_LIMITS.maxBytes))).toBe("");
    }
  });

  it("leaves the decision to the server when the phone reports no type", () => {
    expect(checkPhotoFile(file(""))).toBe("");
  });

  it("refuses other kinds of file with a plain message", () => {
    for (const type of ["image/gif", "image/heic", "application/pdf", "text/plain"]) {
      expect(checkPhotoFile(file(type))).toBe(
        "This kind of file cannot be used. Please choose a JPEG, PNG or WebP picture.",
      );
    }
  });

  it("refuses an empty file and one over ten megabytes", () => {
    expect(checkPhotoFile(file("image/jpeg", 0))).toBe("That file is empty.");
    expect(checkPhotoFile(file("image/jpeg", PHOTO_LIMITS.maxBytes + 1))).toBe("That photo is larger than 10 MB.");
    expect(checkPhotoFile(null)).toBe("That file is empty.");
  });
});