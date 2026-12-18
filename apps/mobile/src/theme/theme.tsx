import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AccessibilityInfo, Appearance, useColorScheme } from "react-native";
import {
  blend,
  brandPalette,
  contrast,
  ensureContrast,
  neutrals,
} from "./palette";
import { darkTokens, lightTokens, type ColorTokens } from "./tokens.generated";

export type Scheme = "light" | "dark";
export type ThemePreference = Scheme | "system";

/** A device setting, not account data: it survives sign-out. */
export const THEME_KEY = "schoolhub:theme";

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
} as const;
/** 8 for inputs, 12 for cards, full for pills. */
export const radius = {
  sm: 8,
  md: 12,
  lg: 12,
  xl: 12,
  sheet: 20,
  pill: 999,
} as const;

/** Inter, loaded in the root layout. */
export const fonts = {
  regular: "Inter_400Regular",
  medium: "Inter_500Medium",
  semibold: "Inter_600SemiBold",
  // Three weights only; heavier names map to semibold.
  bold: "Inter_600SemiBold",
  extrabold: "Inter_600SemiBold",
} as const;

export const type = {
  display: {
    fontFamily: fonts.extrabold,
    fontSize: 36,
    lineHeight: 42,
    letterSpacing: -1,
  },
  largeTitle: {
    fontFamily: fonts.extrabold,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.8,
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.4,
  },
  headline: {
    fontFamily: fonts.semibold,
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: -0.2,
  },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  bodyStrong: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 22 },
  caption: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  overline: {
    fontFamily: fonts.bold,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 1,
  },
} as const;

export type TenantBranding = {
  name?: string;
  logoUrl?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
};

type ThemeValue = {
  scheme: Scheme;
  isDark: boolean;
  /** What the user chose; `scheme` is what that resolves to right now. */
  preference: ThemePreference;
  setPreference: (value: ThemePreference) => void;
  colors: ColorTokens;
  /** Brand accent: the school's primary colour when set, otherwise the platform primary. */
  accent: string;
  accentSecondary: string;
  heroGradient: readonly [string, string];
  tenant: TenantBranding | null;
  reduceMotion: boolean;
  setTenant: (value: TenantBranding | null) => void;
};

const ThemeContext = createContext<ThemeValue | null>(null);

/** Softer than the web tokens, which glare on the mobile charcoal. */
const darkStatus = {
  destructive: "#EE8C96",
  destructiveForeground: "#2B0B10",
  success: "#5FC99B",
  successForeground: "#04200F",
  warning: "#E2B466",
  warningForeground: "#241603",
  info: "#72BFE6",
  infoForeground: "#041B26",
} as const;

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [tenant, setTenant] = useState<TenantBranding | null>(null);
  const [reduceMotion, setReduceMotion] = useState(false);

  const [preference, setPreferenceState] = useState<ThemePreference>("system");

  // Also tells native surfaces (keyboard, alerts, pickers) which to use.
  const apply = useCallback((value: ThemePreference) => {
    setPreferenceState(value);
    Appearance.setColorScheme?.(value === "system" ? "unspecified" : value);
  }, []);
  const chosen = useRef(false);
  const setPreference = useCallback(
    (value: ThemePreference) => {
      chosen.current = true;
      apply(value);
      void AsyncStorage.setItem(THEME_KEY, value).catch(() => undefined);
    },
    [apply],
  );
  useEffect(() => {
    void AsyncStorage.getItem(THEME_KEY)
      .then((saved) => {
        if (!chosen.current && (saved === "light" || saved === "dark"))
          apply(saved);
      })
      .catch(() => undefined);
  }, [apply]);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const motionSub = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduceMotion,
    );
    return () => motionSub.remove();
  }, []);

  const resolved = preference === "system" ? system : preference;
  const scheme: Scheme = resolved === "dark" ? "dark" : "light";

  const value = useMemo<ThemeValue>(() => {
    const base = scheme === "dark" ? darkTokens : lightTokens;
    const mobile = neutrals[scheme];
    const brand = brandPalette(
      tenant?.primaryColor,
      tenant?.secondaryColor,
      scheme,
    );
    // Every action, link and selected item takes the school colour.
    const accent = brand.focus;
    const accentSecondary = brand.gradient[1];
    const wash = blend(mobile.card, accent, scheme === "dark" ? 0.16 : 0.1);
    const colors: ColorTokens = {
      ...base,
      ...mobile,
      ...(scheme === "dark" ? darkStatus : null),
      cardForeground: mobile.foreground,
      popover: mobile.elevated,
      popoverForeground: mobile.foreground,
      primary: accent,
      ring: accent,
      primaryForeground:
        contrast("#FFFFFF", accent) >= contrast("#0B1220", accent)
          ? "#FFFFFF"
          : "#0B1220",
      accent: wash,
      accentForeground: ensureContrast(accent, wash),
    };
    return {
      scheme,
      isDark: scheme === "dark",
      preference,
      setPreference,
      colors,
      accent,
      accentSecondary,
      heroGradient: brand.gradient,
      tenant,
      reduceMotion,
      setTenant,
    };
  }, [scheme, preference, setPreference, tenant, reduceMotion]);

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside <ThemeProvider>");
  return ctx;
}

/** "#rrggbb" + alpha 0..1 -> rgba(). */
export function withAlpha(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  const full =
    h.length === 3
      ? h
          .split("")
          .map((c) => c + c)
          .join("")
      : h;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Quiet, neutral shadows. Level 1 rests on the canvas, 2 floats above it
 * (menus, toasts), 3 is chrome. Dark mode uses a faint top highlight.
 */
export function elevation(
  scheme: Scheme,
  level: 0 | 1 | 2 | 3 = 1,
): { boxShadow: string } | Record<string, never> {
  if (level === 0) return {};
  if (scheme === "dark")
    return { boxShadow: "0px 1px 0px rgba(255,255,255,0.05) inset" };
  return {
    boxShadow: `0px ${level}px ${level * 4}px rgba(16,24,40,${0.04 + level * 0.02})`,
  };
}
