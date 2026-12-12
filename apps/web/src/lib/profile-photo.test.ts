import { describe, expect, it } from "vitest";
import {
  PROFILE_PHOTO_MAX_PICK_BYTES,
  checkProfilePhoto,
  fitWithin,
  prepareProfilePhoto,
} from "./profile-photo";

describe("checkProfilePhoto", () => {
  it("accepts JPEG, PNG and WebP, including large phone photos", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp"]) {
      expect(checkProfilePhoto({ type, size: 6 * 1024 * 1024 })).toBeNull();
    }
  });

  it("rejects other formats with a plain message", () => {
    expect(checkProfilePhoto({ type: "image/gif", size: 1000 })).toMatch(/JPG, PNG or WebP/);
    expect(checkProfilePhoto({ type: "application/pdf", size: 1000 })).toMatch(/JPG, PNG or WebP/);
  });

  it("rejects files that are absurdly large", () => {
    expect(checkProfilePhoto({ type: "image/jpeg", size: PROFILE_PHOTO_MAX_PICK_BYTES + 1 })).toMatch(/too large/);
  });
});

describe("fitWithin", () => {
  it("scales the longest side down and keeps the shape", () => {
    expect(fitWithin(4000, 3000, 800)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(3000, 4000, 800)).toEqual({ width: 600, height: 800 });
  });

  it("never enlarges a small image", () => {
    expect(fitWithin(300, 200, 800)).toEqual({ width: 300, height: 200 });
  });
});

describe("prepareProfilePhoto without a browser", () => {
  const photo = (bytes: number) => new File([new Uint8Array(bytes)], "p.jpg", { type: "image/jpeg" });

  it("passes a small photo through unchanged", async () => {
    const small = photo(1000);
    await expect(prepareProfilePhoto(small)).resolves.toBe(small);
  });

  it("refuses a photo over the upload limit it cannot shrink", async () => {
    await expect(prepareProfilePhoto(photo(3 * 1024 * 1024))).rejects.toThrow(/too large/);
  });
});
