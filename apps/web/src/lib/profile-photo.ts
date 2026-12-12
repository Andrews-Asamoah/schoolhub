/** Formats the API accepts for a profile photo. */
export const PROFILE_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
/** Largest file a person may pick. Photos are shrunk before upload, so this can be generous. */
export const PROFILE_PHOTO_MAX_PICK_BYTES = 20 * 1024 * 1024;
/** The API rejects uploads over 2 MB. */
export const PROFILE_PHOTO_MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
/** Longest side after resizing. The API keeps at most 512px, so this leaves headroom. */
export const PROFILE_PHOTO_MAX_EDGE = 800;

/** Returns a message when the file cannot be used as a profile photo, otherwise null. */
export function checkProfilePhoto(file: { type: string; size: number }): string | null {
  if (!(PROFILE_PHOTO_TYPES as readonly string[]).includes(file.type)) {
    return "Choose a JPG, PNG or WebP image.";
  }
  if (file.size > PROFILE_PHOTO_MAX_PICK_BYTES) {
    return "That photo is too large. Choose one under 20 MB.";
  }
  return null;
}

/** Scales a size down so its longest side is at most `maxEdge`, keeping the aspect ratio. Never enlarges. */
export function fitWithin(width: number, height: number, maxEdge: number) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Makes a picked photo ready to upload: applies the camera's rotation, shrinks it to
 * a sensible size and re-encodes it as a small JPEG. A 6 MB phone photo becomes
 * roughly 100 KB, so it uploads quickly and never hits the size limit.
 */
export async function prepareProfilePhoto(file: File): Promise<File> {
  const canResize =
    typeof createImageBitmap === "function" && typeof document !== "undefined";
  if (!canResize) {
    if (file.size > PROFILE_PHOTO_MAX_UPLOAD_BYTES) {
      throw new Error("That photo is too large for this browser to shrink. Choose one under 2 MB.");
    }
    return file;
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("That image could not be read. Try a different photo.");
  }
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, PROFILE_PHOTO_MAX_EDGE);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    // JPEG has no transparency, so put transparent PNGs on white instead of black.
    context.fillStyle = "#ffffff"; // theme-allow: image background, not UI colour
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    if (!blob || blob.size > PROFILE_PHOTO_MAX_UPLOAD_BYTES) {
      if (file.size <= PROFILE_PHOTO_MAX_UPLOAD_BYTES) return file;
      throw new Error("That photo could not be shrunk enough to upload. Try a smaller one.");
    }
    return new File([blob], "profile-photo.jpg", { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}
