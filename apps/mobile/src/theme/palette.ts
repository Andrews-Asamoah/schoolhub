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
  emerald: ["#047857", "#34D399"],
  amber: ["#B45309", "#FBBF24"],
  teal: ["#0F766E", "#2DD4BF"],
  sky: ["#0369A1", "#38BDF8"],
  rose: ["#E11D48", "#FB7185"],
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
  dark: {
    background: "#0B1220",
    card: "#111C2E",
    elevated: "#17243A",
    foreground: "#F1F5F9",
    mutedForeground: "#A7B4C7",
    border: "#29384D",
    input: "#34445C",
    primary: "#8B9CFF",
    primaryForeground: "#0B1220",
    accent: "#202D46",
    accentForeground: "#E2E8F0",
    secondary: "#1B2940",
    secondaryForeground: "#DCE5F1",
    muted: "#182438",
    ring: "#9AA9FF",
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
const statusHues = new Set<Hue>(["emerald", "amber", "rose"]);
const neutralHue = ["#475569", "#CBD5E1"] as const;
export function modulePalette(hue: Hue, scheme: PaletteScheme = "light") {
  const status = statusHues.has(hue);
  const [solid, darkInk] = status ? hueValues[hue] : neutralHue;
  const base = neutrals[scheme];
  const tint = blend(
    base.card,
    scheme === "light" ? solid : darkInk,
    scheme === "light" ? 0.1 : 0.16,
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
  const solid = ensureContrast(safeHex(primary, "#073480"), "#FFFFFF");
  const end = ensureContrast(
    blend(solid, safeHex(secondary, "#164C9E"), 0.6),
    "#FFFFFF",
  );
  return {
    solid,
    gradient: [solid, end] as const,
    focus: ensureContrast(safeHex(primary, "#073480"), neutrals[scheme].card),
    onSolid: "#FFFFFF",
  };
}
