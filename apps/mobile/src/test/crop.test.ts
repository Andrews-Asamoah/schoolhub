import { clampPan, cropRect, coverScale } from "@/lib/crop";

const landscape = { imageWidth: 2000, imageHeight: 1000, frame: 300 };

test("at 1x the crop is the centred square of the short side", () => {
  expect(cropRect({ ...landscape, scale: 1, tx: 0, ty: 0 })).toEqual({
    originX: 500,
    originY: 0,
    width: 1000,
    height: 1000,
  });
});

test("zooming in selects a smaller square around the centre", () => {
  expect(cropRect({ ...landscape, scale: 2, tx: 0, ty: 0 })).toEqual({
    originX: 750,
    originY: 250,
    width: 500,
    height: 500,
  });
});

test("dragging the image right moves the crop left, and is clamped to the photo", () => {
  const dragged = cropRect({ ...landscape, scale: 1, tx: 100, ty: 0 });
  expect(dragged.originX).toBeLessThan(500);
  const far = cropRect({ ...landscape, scale: 1, tx: 10_000, ty: 0 });
  expect(far.originX).toBe(0);
  expect(far.originX + far.width).toBeLessThanOrEqual(2000);
});

test("pan never exposes an empty edge, and zoom is limited", () => {
  const base = coverScale(landscape);
  expect(clampPan({ ...landscape, scale: 1, tx: 0, ty: 999 }).ty).toBe(0);
  const maxX = (2000 * base - 300) / 2;
  expect(clampPan({ ...landscape, scale: 1, tx: -9999, ty: 0 }).tx).toBeCloseTo(
    -maxX,
  );
  const huge = cropRect({ ...landscape, scale: 99, tx: 0, ty: 0 });
  expect(huge.width).toBe(200); // capped at 5x: 1000 / 5
});

test("a portrait photo is cropped from its width", () => {
  const rect = cropRect({
    imageWidth: 1000,
    imageHeight: 3000,
    frame: 300,
    scale: 1,
    tx: 0,
    ty: 0,
  });
  expect(rect).toEqual({
    originX: 0,
    originY: 1000,
    width: 1000,
    height: 1000,
  });
});
