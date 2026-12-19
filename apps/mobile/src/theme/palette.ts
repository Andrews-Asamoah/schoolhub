/** Additive mobile palette. Generated web tokens remain untouched. */
export type Hue =
  | "indigo"
  | "emerald"
  | "amber"
  | "teal"
  | "sky"
  | "rose"
  | "violet"
  | "orange"
  | "pink";
export type PaletteScheme = "light" | "dark";
/** [solid fill (white text ≥ 4.5:1), ink used on dark surfaces]. */
export const hueValues: Record<Hue, readonly [string, string]> = {
  indigo: ["#4F46E5", "#A5B4FC"],
  emerald: ["#047857", "#5FC99B"],
  amber: ["#B45309", "#E2B466"],
  teal: ["#0F766E", "#2DD4BF"],
  sky: ["#0369A1", "#38BDF8"],
  rose: ["#E11D48", "#EE8C96"],
  violet: ["#7C3AED", "#C4B5FD"],
  orange: ["#C2410C", "#FB923C"],
  pink: ["#DB2777", "#F472B6"],
};
/** Second gradient stop per hue: an analogous neighbour for depth. */
export const hueGradientEnd: Record<Hue, string> = {
  indigo: "#9333EA",
  emerald: "#0891B2",
  amber: "#DC2626",
  teal: "#2563EB",
  sky: "#6D28D9",
  rose: "#A21CAF",
  violet: "#DB2777",
  orange: "#BE123C",
  pink: "#7C3AED",
};
/**
 * Neutral surfaces. Light mode is a crisp cool-white canvas with pure-white
 * cards; dark mode uses neutral slate/navy surfaces with restrained indigo accents.
 * Mobile-only overrides of the generated web tokens.
 */
export const neutrals = {
  light: {
    background: "#F6F7F9",
    card: "#FFFFFF",
    elevated: "#FFFFFF",
    foreground: "#111827",
    mutedForeground: "#525A6A",
    border: "#E5E7EB",
    input: "#CBD0D8",
    primary: "#4F46E5",
    primaryForeground: "#FFFFFF",
    accent: "#EAE8FF",
    accentForeground: "#2E2A8F",
    secondary: "#EEF0F3",
    secondaryForeground: "#1F2937",
    muted: "#EEF0F3",
    ring: "#7C6CF5",
  },
  // Charcoal with a faint cool cast. Depth comes from lighter surfaces rather
  // than shadows; text is off-white and accents are softened to avoid glare.
  dark: {
    background: "#101113",
    card: "#18191C",
    elevated: "#202227",
    foreground: "#E8E9EB",
    mutedForeground: "#9CA1AA",
    border: "#2C2E34",
    input: "#4A4E57",
    primary: "#A6B4F2",
    primaryForeground: "#12141C",
    accent: "#272A35",
    accentForeground: "#E3E6F2",
    secondary: "#25272C",
    secondaryForeground: "#DBDDE2",
    muted: "#222428",
    ring: "#A6B4F2",
  },
} as const;
function rgb(hex: string) {
  const h = hex.slice(1);
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
}
export function blend(a: string, b: string, t: number): string {
  const x = rgb(a),
    y = rgb(b);
  return (
    "#" +
    x
      .map((v, i) =>
        Math.round(v + (y[i]! - v) * t)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
export function contrast(a: string, b: string): number {
  const luminance = (h: string) =>
    rgb(h)
      .map((v) => v / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i]!, 0);
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export function safeHex(
  value: string | null | undefined,
  fallback: string,
): string {
  return value && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim())
    ? value.trim()
    : fallback;
}
/** Smallest blend towards black/white that meets the requested contrast. */
export function ensureContrast(
  foreground: string,
  background: string,
  minimum = 4.5,
): string {
  if (contrast(foreground, background) >= minimum) return foreground;
  const target =
    contrast("#FFFFFF", background) > contrast("#000000", background)
      ? "#FFFFFF"
      : "#000000";
  for (let i = 1; i <= 100; i++) {
    const result = blend(foreground, target, i / 100);
    if (contrast(result, background) >= minimum) return result;
  }
  return target;
}
/** `hex` with its hue kept, saturation capped and lightness replaced. */
function tone(hex: string, maxSaturation: number, lightness: number) {
  const [r, g, b] = rgb(hex).map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  const current = max - delta / 2;
  const saturation = delta
    ? Math.min(maxSaturation, delta / (1 - Math.abs(2 * current - 1)))
    : 0;
  const hue = !delta
    ? 0
    : max === r
      ? ((g - b) / delta + 6) % 6
      : max === g
        ? (b - r) / delta + 2
        : (r - g) / delta + 4;
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const channel = (n: number) => {
    const k = (n + hue * 2) % 12;
    const value =
      lightness - (chroma / 2) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}
const statusHues = new Set<Hue>(["emerald", "amber", "rose"]);
const neutralHue = ["#475569", "#CBD5E1"] as const;
/**
 * Interface colour: only the status hues (green, amber, red) carry colour;
 * every other hue renders neutral so colour keeps its meaning.
 */
export function modulePalette(hue: Hue, scheme: PaletteScheme = "light") {
  return buildPalette(hue, scheme, statusHues.has(hue));
}
/** Data colour: charts tell their series apart by hue, so every hue is vivid. */
export function chartPalette(hue: Hue, scheme: PaletteScheme = "light") {
  return buildPalette(hue, scheme, true);
}
function buildPalette(hue: Hue, scheme: PaletteScheme, status: boolean) {
  const [solid, darkInk] = status ? hueValues[hue] : neutralHue;
  const base = neutrals[scheme];
  const tint = blend(
    base.card,
    scheme === "light" ? solid : darkInk,
    scheme === "light" ? 0.1 : 0.12,
  );
  const ink = ensureContrast(scheme === "light" ? solid : darkInk, tint);
  return {
    solid,
    ink,
    tint,
    /** A stronger wash, for borders and pressed states. */
    edge: blend(
      base.card,
      scheme === "light" ? solid : darkInk,
      scheme === "light" ? 0.22 : 0.3,
    ),
    onSolid: "#FFFFFF",
    gradient: [
      solid,
      status ? ensureContrast(hueGradientEnd[hue], "#FFFFFF") : solid,
    ] as const,
  };
}
export function brandPalette(
  primary?: string | null,
  secondary?: string | null,
  scheme: PaletteScheme = "light",
) {
  const brand = safeHex(primary, "#073480");
  const partner = safeHex(secondary, "#164C9E");
  if (scheme === "dark") {
    // A saturated block glares on a dark canvas and a navy one disappears into
    // it, so dark mode keeps the school's hue and moves its lightness.
    const deep = (hex: string) =>
      ensureContrast(tone(hex, 0.45, 0.24), "#FFFFFF");
    return {
      solid: deep(brand),
      gradient: [deep(brand), deep(partner)] as const,
      focus: ensureContrast(tone(brand, 0.75, 0.75), neutrals.dark.card, 6),
      onSolid: "#FFFFFF",
    };
  }
  const solid = ensureContrast(brand, "#FFFFFF");
  const end = ensureContrast(blend(solid, partner, 0.6), "#FFFFFF");
  return {
    solid,
    gradient: [solid, end] as const,
    focus: ensureContrast(brand, neutrals.light.card),
    onSolid: "#FFFFFF",
  };
}
