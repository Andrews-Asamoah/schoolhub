import {
  contrast,
  neutrals,
  backdropWashes,
  modulePalette,
} from "@/theme/palette";

describe("mobile dark palette", () => {
  const dark = neutrals.dark;

  it("keeps primary and muted text readable on every standard dark surface", () => {
    for (const surface of [dark.background, dark.card, dark.elevated]) {
      expect(contrast(dark.foreground, surface)).toBeGreaterThanOrEqual(7);
      expect(contrast(dark.mutedForeground, surface)).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });

  it("keeps controls and accents distinct from the dark canvas", () => {
    expect(contrast(dark.primary, dark.card)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark.primaryForeground, dark.primary)).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(contrast(dark.accentForeground, dark.accent)).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(
      contrast(dark.secondaryForeground, dark.secondary),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("preserves readable text over tenant-colour backdrop washes", () => {
    const washes = backdropWashes("#4F46E5", "#0F766E", "dark");
    expect(
      contrast(dark.foreground, washes.composite),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrast(dark.mutedForeground, washes.composite),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps tinted module surfaces legible in dark mode", () => {
    for (const hue of [
      "indigo",
      "emerald",
      "amber",
      "teal",
      "sky",
      "rose",
      "violet",
      "orange",
      "pink",
    ] as const) {
      const module = modulePalette(hue, "dark");
      expect(contrast(dark.foreground, module.tint)).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrast(module.ink, module.tint)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
