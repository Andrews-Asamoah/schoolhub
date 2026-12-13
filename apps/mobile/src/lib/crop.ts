export type CropView = {
  /** Source image size in pixels. */
  imageWidth: number;
  imageHeight: number;
  /** Side of the square crop frame on screen. */
  frame: number;
  /** Zoom on top of "cover the frame" (1 = the image just fills it). */
  scale: number;
  /** Pan of the image from the frame centre, in screen points. */
  tx: number;
  ty: number;
};

export const MIN_SCALE = 1;
export const MAX_SCALE = 5;

/** Scale that makes the image's short side exactly fill the frame. */
export const coverScale = ({
  imageWidth,
  imageHeight,
  frame,
}: Pick<CropView, "imageWidth" | "imageHeight" | "frame">) =>
  frame / Math.min(imageWidth, imageHeight);

export const clampScale = (scale: number) =>
  Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

/** Keeps the image covering the whole frame; no empty edges can be saved. */
export function clampPan(view: CropView) {
  const base = coverScale(view) * clampScale(view.scale);
  const maxX = Math.max(0, (view.imageWidth * base - view.frame) / 2);
  const maxY = Math.max(0, (view.imageHeight * base - view.frame) / 2);
  return {
    tx: Math.min(maxX, Math.max(-maxX, view.tx)),
    ty: Math.min(maxY, Math.max(-maxY, view.ty)),
  };
}

/** The square, in source pixels, that is currently inside the frame. */
export function cropRect(view: CropView) {
  const scale = clampScale(view.scale);
  const { tx, ty } = clampPan({ ...view, scale });
  const pixelsPerPoint = 1 / (coverScale(view) * scale);
  const size = Math.min(
    Math.min(view.imageWidth, view.imageHeight),
    Math.round(view.frame * pixelsPerPoint),
  );
  const centreX = view.imageWidth / 2 - tx * pixelsPerPoint;
  const centreY = view.imageHeight / 2 - ty * pixelsPerPoint;
  return {
    originX: Math.min(
      view.imageWidth - size,
      Math.max(0, Math.round(centreX - size / 2)),
    ),
    originY: Math.min(
      view.imageHeight - size,
      Math.max(0, Math.round(centreY - size / 2)),
    ),
    width: size,
    height: size,
  };
}
