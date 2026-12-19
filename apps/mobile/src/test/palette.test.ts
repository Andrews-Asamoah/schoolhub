import {
  brandPalette,
  contrast,
  hueValues,
  chartPalette,
  modulePalette,
  neutrals,
  safeHex,
} from "@/theme/palette";
for (const scheme of ["light", "dark"] as const) {
  test(`${scheme}: every module label remains readable on both card and tint`, () => {
    for (const hue of Object.keys(hueValues) as (keyof typeof hueValues)[]) {
      const p = modulePalette(hue, scheme);
      expect(contrast(p.ink, p.tint)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.ink, neutrals[scheme].card)).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });
  test(`${scheme}: hostile tenant colours cannot break white hero text or focus`, () => {
    for (const colour of [
      "#fff",
      "#000",
      "#ff0",
      "#0f0",
      "#0ff",
      "#F00",
      "#808080",
      "bad",
    ]) {
      const p = brandPalette(colour, "#FFF", scheme);
      p.gradient.forEach((bg) =>
        expect(contrast("#FFFFFF", bg)).toBeGreaterThanOrEqual(4.5),
      );
      expect(contrast(p.focus, neutrals[scheme].card)).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });
}
test("colour validation excludes CSS injection and accepts short hex", () => {
  expect(safeHex("url(secret)", "#4338CA")).toBe("#4338CA");
  expect(safeHex(" #abc ", "#4338CA")).toBe("#abc");
});
test("only status hues carry colour", () => {
  for (const scheme of ["light", "dark"] as const) {
    const neutral = modulePalette("indigo", scheme);
    for (const hue of ["violet", "sky", "orange", "pink", "teal"] as const)
      expect(modulePalette(hue, scheme)).toEqual(neutral);
    for (const hue of ["emerald", "amber", "rose"] as const)
      expect(modulePalette(hue, scheme).solid).not.toBe(neutral.solid);
  }
});

test("charts keep every hue vivid while interface colour stays neutral", () => {
  for (const scheme of ["light", "dark"] as const) {
    const hues = ["indigo", "teal", "sky", "pink", "violet"] as const;
    const solids = hues.map((hue) => chartPalette(hue, scheme).solid);
    expect(new Set(solids).size).toBe(hues.length);
    for (const hue of hues) {
      expect(modulePalette(hue, scheme).solid).toBe(
        modulePalette("indigo", scheme).solid,
      );
      const p = chartPalette(hue, scheme);
      expect(contrast(p.ink, p.tint)).toBeGreaterThanOrEqual(4.5);
    }
  }
});
