import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { AccessibilityInfo, useColorScheme } from "react-native";
import { brandPalette, neutrals } from "./palette";
import { darkTokens, lightTokens, type ColorTokens } from "./tokens.generated";

export type SchemePreference = "system" | "light" | "dark";
export type Scheme = "light" | "dark";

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
export const radius = {
  sm: 12,
  md: 16,
  lg: 20,
  xl: 28,
  sheet: 32,
  pill: 999,
} as const;

/** Inter, loaded in the root layout. */
export const fonts = {
  regular: "Inter_400Regular",
  medium: "Inter_500Medium",
  semibold: "Inter_600SemiBold",
  bold: "Inter_700Bold",
  extrabold: "Inter_800ExtraBold",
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
  colors: ColorTokens;
  /** Brand accent: the school's primary colour when set, otherwise the platform primary. */
  accent: string;
  accentSecondary: string;
  heroGradient: readonly [string, string];
  tenant: TenantBranding | null;
  schemePreference: SchemePreference;
  reduceMotion: boolean;
  setSchemePreference: (value: SchemePreference) => void;
  setTenant: (value: TenantBranding | null) => void;
};

const ThemeContext = createContext<ThemeValue | null>(null);

const SCHEME_KEY = "schoolhub:scheme-preference";

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [schemePreference, setSchemePref] =
    useState<SchemePreference>("system");
  const [tenant, setTenant] = useState<TenantBranding | null>(null);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    void AsyncStorage.getItem(SCHEME_KEY).then((scheme) => {
      if (scheme === "light" || scheme === "dark" || scheme === "system")
        setSchemePref(scheme);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const motionSub = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduceMotion,
    );
    return () => motionSub.remove();
  }, []);

  const setSchemePreference = useCallback((value: SchemePreference) => {
    setSchemePref(value);
    void AsyncStorage.setItem(SCHEME_KEY, value);
  }, []);

  const scheme: Scheme =
    schemePreference === "system"
      ? system === "dark"
        ? "dark"
        : "light"
      : schemePreference;

  const value = useMemo<ThemeValue>(() => {
    const base = scheme === "dark" ? darkTokens : lightTokens;
    const mobile = neutrals[scheme];
    const colors: ColorTokens = {
      ...base,
      ...mobile,
      cardForeground: mobile.foreground,
      popover: mobile.elevated,
      popoverForeground: mobile.foreground,
    };
    const brand = brandPalette(
      tenant?.primaryColor,
      tenant?.secondaryColor,
      scheme,
    );
    const accent = brand.focus;
    const accentSecondary = brand.gradient[1];
    return {
      scheme,
      isDark: scheme === "dark",
      colors,
      accent,
      accentSecondary,
      heroGradient: brand.gradient,
      tenant,
      schemePreference,
      reduceMotion,
      setSchemePreference,
      setTenant,
    };
  }, [scheme, tenant, schemePreference, reduceMotion, setSchemePreference]);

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
 * Layered, tinted shadows (the depth system). Level 1 rests on the canvas,
 * 2 floats above it (menus, toasts), 3 is chrome. Pass `glow` for a coloured
 * halo under hero cards and primary buttons. Dark mode drops shadows for a
 * faint top highlight, since shadows vanish on dark canvases.
 */
export function elevation(
  scheme: Scheme,
  level: 0 | 1 | 2 | 3 = 1,
  glow?: string,
): { boxShadow: string } | Record<string, never> {
  if (level === 0 && !glow) return {};
  if (glow)
    return {
      boxShadow: `0px ${6 + level * 4}px ${14 + level * 8}px ${withAlpha(glow, scheme === "dark" ? 0.4 : 0.34)}`,
    };
  if (scheme === "dark")
    return {
      boxShadow: [
        "0px 1px 0px rgba(255,255,255,0.05) inset",
        `0px ${level * 6}px ${level * 14}px rgba(0,0,0,${0.25 + level * 0.1})`,
      ].join(", "),
    };
  return {
    boxShadow: [
      "0px 1px 2px rgba(40,30,120,0.05)",
      `0px ${level * 4}px ${level * 12}px rgba(60,50,160,${0.05 + level * 0.025})`,
    ].join(", "),
  };
}
