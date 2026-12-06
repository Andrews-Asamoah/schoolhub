/** Brand colours as the API stores them: a full "#RRGGBB" value. */
export const DEFAULT_PRIMARY_COLOR = "#3B82F6";
export const DEFAULT_SECONDARY_COLOR = "#10B981";

/** Accepts "#3b82f6", "3B82F6" or the short "#38f" and returns "#3B82F6", or null when it is not a colour. */
export function normalizeHexColor(input: string): string | null {
  const hex = input.trim().replace(/^#/, "");
  if (!/^(?:[\da-f]{3}|[\da-f]{6})$/i.test(hex)) return null;
  const full = hex.length === 3 ? [...hex].map((part) => part + part).join("") : hex;
  return `#${full.toUpperCase()}`;
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const [red, green, blue] = channels.map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG contrast ratio between two colours (1 to 21), or null if either is not a valid colour. */
export function contrastRatio(a: string, b: string): number | null {
  const first = normalizeHexColor(a);
  const second = normalizeHexColor(b);
  if (!first || !second) return null;
  const [light, dark] = [luminance(first), luminance(second)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** The lowest contrast for white text that still reads on a header or button (WCAG's large-text minimum). */
export const MIN_WHITE_TEXT_CONTRAST = 3;

/**
 * Brand colours fill table headers and buttons under white text on report cards, finance exports and the
 * admissions page, so a very light colour makes those unreadable. Returns a warning, or null when it is fine.
 */
export function brandColorWarning(color: string): string | null {
  const ratio = contrastRatio(color, "#FFFFFF");
  if (ratio === null || ratio >= MIN_WHITE_TEXT_CONTRAST) return null;
  return "White text will be hard to read on this colour. Choose a darker one.";
}
