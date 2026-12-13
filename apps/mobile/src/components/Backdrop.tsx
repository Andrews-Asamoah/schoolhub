import { memo, useId, useMemo } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { backdropWashes } from "@/theme/palette";
import { useTheme } from "@/theme/theme";

/**
 * Soft "aurora" canvas that every screen sits on: three overlapping glows (the
 * school's primary top-right, its secondary mid-left and a blend of the two
 * bottom-right) drawn once, statically, in a single SVG sized to the screen.
 * Strength is capped per colour by `backdropWashes`, so any tenant colour
 * keeps text readable (the contrast audit exercises the same function).
 */
export const Backdrop = memo(function Backdrop() {
  const { colors, accent, accentSecondary, scheme } = useTheme();
  const { width: w, height: h } = useWindowDimensions();
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const primary = accent ?? colors.primary;
  const secondary = accentSecondary ?? primary;
  const mode = scheme === "dark" ? "dark" : "light";
  const washes = useMemo(
    () => backdropWashes(primary, secondary, mode),
    [primary, secondary, mode],
  );
  const glows = [
    {
      key: "a",
      cx: w * 0.92,
      cy: -h * 0.02,
      r: Math.max(w, h * 0.5) * 0.95,
      ...washes.primary,
    },
    { key: "b", cx: -w * 0.08, cy: h * 0.36, r: w * 0.95, ...washes.secondary },
    { key: "c", cx: w * 1.05, cy: h * 0.9, r: w * 1.0, ...washes.tertiary },
  ];
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width={w} height={h}>
        <Defs>
          {glows.map((g) => (
            <RadialGradient
              key={g.key}
              id={`${id}${g.key}`}
              gradientUnits="userSpaceOnUse"
              cx={g.cx}
              cy={g.cy}
              fx={g.cx}
              fy={g.cy}
              r={g.r}
            >
              <Stop offset="0" stopColor={g.color} stopOpacity={g.alpha} />
              <Stop
                offset="0.55"
                stopColor={g.color}
                stopOpacity={g.alpha * 0.35}
              />
              <Stop offset="1" stopColor={g.color} stopOpacity={0} />
            </RadialGradient>
          ))}
        </Defs>
        {glows.map((g) => (
          <Rect
            key={g.key}
            x="0"
            y="0"
            width={w}
            height={h}
            fill={`url(#${id}${g.key})`}
          />
        ))}
      </Svg>
    </View>
  );
});
