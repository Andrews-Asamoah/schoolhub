import { useEffect, useId } from "react";
import { View } from "react-native";
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Rect,
  Stop,
  Text as SvgText,
} from "react-native-svg";
import Animated, {
  useAnimatedProps,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { Text } from "@/components/Typography";
import { blend, modulePalette, type Hue } from "@/theme/palette";
import { fonts, type, useTheme } from "@/theme/theme";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const uid = (raw: string) => raw.replace(/[^a-zA-Z0-9]/g, "");

export type ChartValue = { label: string; value: number; hue?: Hue };

export function chartValues(data: readonly ChartValue[]) {
  return data.map((d) => ({
    ...d,
    value: Number.isFinite(d.value) ? Math.max(0, d.value) : 0,
  }));
}

/** Title plus one keyed row per datum. The colour dot is decorative. */
function Legend({
  label,
  data,
  showTitle = true,
}: {
  label: string;
  data: readonly ChartValue[];
  showTitle?: boolean;
}) {
  const { colors, scheme } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      {showTitle ? (
        <Text
          accessibilityRole="header"
          style={[type.headline, { color: colors.foreground }]}
        >
          {label}
        </Text>
      ) : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {data.map((d, i) => (
          <View
            key={`${d.label}-${i}`}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              borderRadius: 999,
              paddingHorizontal: 10,
              paddingVertical: 4,
              backgroundColor: modulePalette(d.hue ?? "indigo", scheme).tint,
            }}
          >
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                width: 8,
                height: 8,
                borderRadius: 4,
                backgroundColor: modulePalette(d.hue ?? "indigo", scheme).ink,
              }}
            />
            <Text
              style={[
                type.caption,
                { color: colors.foreground, fontFamily: fonts.medium },
              ]}
            >
              {d.label}: {d.value}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const hidden = {
  accessibilityElementsHidden: true,
  importantForAccessibility: "no-hide-descendants",
} as const;

export function ProgressRing({
  label,
  value,
  total = 100,
  hue = "emerald",
  size = 112,
}: {
  label: string;
  value: number;
  total?: number;
  hue?: Hue;
  size?: number;
}) {
  const { scheme, colors, reduceMotion } = useTheme();
  const progress =
    total > 0 && Number.isFinite(total) && Number.isFinite(value)
      ? Math.max(0, Math.min(1, value / total))
      : 0;
  const p = modulePalette(hue, scheme);
  const gradientId = uid(useId());
  const arc: readonly [string, string] =
    scheme === "dark" ? [p.ink, blend(p.ink, "#FFFFFF", 0.25)] : p.gradient;
  const stroke = Math.round(size * 0.105);
  const r = (size - stroke) / 2;
  const c = size / 2;
  const circumference = 2 * Math.PI * r;
  const amount = useSharedValue(progress);
  useEffect(() => {
    amount.set(
      reduceMotion ? progress : withTiming(progress, { duration: 650 }),
    );
  }, [progress, reduceMotion, amount]);
  const animated = useAnimatedProps(() => ({
    strokeDashoffset: circumference * (1 - amount.value),
  }));
  const percent = Math.round(progress * 100);
  return (
    <View style={{ gap: 10, alignItems: "center" }}>
      <View
        {...hidden}
        style={{
          width: size,
          height: size,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <Defs>
            <LinearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={arc[0]} />
              <Stop offset="1" stopColor={arc[1]} />
            </LinearGradient>
          </Defs>
          <Circle
            cx={c}
            cy={c}
            r={r}
            fill="none"
            stroke={p.tint}
            strokeWidth={stroke}
          />
          <AnimatedCircle
            cx={c}
            cy={c}
            r={r}
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            rotation={-90}
            origin={`${c},${c}`}
            animatedProps={animated}
          />
        </Svg>
        <View style={{ position: "absolute", alignItems: "center" }}>
          <Text
            style={[
              type.title,
              {
                color: colors.foreground,
                fontFamily: fonts.extrabold,
                fontVariant: ["tabular-nums"],
              },
            ]}
          >
            {percent}
            <Text style={[type.caption, { color: colors.mutedForeground }]}>
              %
            </Text>
          </Text>
        </View>
      </View>
      <Text
        accessibilityRole="progressbar"
        accessibilityLabel={label}
        accessibilityValue={{
          min: 0,
          max: 100,
          now: percent,
          text: `${percent}%`,
        }}
        style={[
          type.caption,
          { color: colors.mutedForeground, fontFamily: fonts.semibold },
        ]}
      >
        {label} · {percent}%
      </Text>
    </View>
  );
}

export function BarChart({
  label,
  data,
}: {
  label: string;
  data: readonly ChartValue[];
}) {
  const { scheme, colors } = useTheme();
  const values = chartValues(data);
  const max = Math.max(1, ...values.map((d) => d.value));
  const gradId = uid(useId());
  const W = 300;
  const H = 156;
  const top = 18;
  const base = H - 24;
  const plot = base - top;
  const step = W / Math.max(1, values.length);
  const barW = Math.min(36, step * 0.56);
  return (
    <View style={{ gap: 12 }}>
      <View {...hidden}>
        <Svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`}>
          <Defs>
            {values.map((d, i) => {
              const g = modulePalette(d.hue ?? "indigo", scheme).gradient;
              return (
                <LinearGradient
                  key={i}
                  id={`${gradId}${i}`}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <Stop offset="0" stopColor={g[0]} />
                  <Stop offset="1" stopColor={g[1]} stopOpacity={0.75} />
                </LinearGradient>
              );
            })}
          </Defs>
          {[0, 0.5, 1].map((t) => (
            <Line
              key={t}
              x1={0}
              x2={W}
              y1={base - plot * t}
              y2={base - plot * t}
              stroke={colors.border}
              strokeWidth={1}
              strokeDasharray={t === 0 ? undefined : "3 5"}
            />
          ))}
          {values.map((d, i) => {
            const h = Math.max(d.value > 0 ? 4 : 0, (d.value / max) * plot);
            const x = i * step + (step - barW) / 2;
            return (
              <G key={i}>
                <Rect
                  x={x}
                  y={base - h}
                  width={barW}
                  height={h}
                  rx={7}
                  fill={`url(#${gradId}${i})`}
                />
                <SvgText
                  x={x + barW / 2}
                  y={base - h - 6}
                  fontSize={10}
                  fontWeight="700"
                  textAnchor="middle"
                  fill={colors.foreground}
                >
                  {d.value}
                </SvgText>
                <SvgText
                  x={x + barW / 2}
                  y={H - 7}
                  fontSize={10}
                  textAnchor="middle"
                  fill={colors.mutedForeground}
                >
                  {d.label.length > 9 ? `${d.label.slice(0, 8)}…` : d.label}
                </SvgText>
              </G>
            );
          })}
        </Svg>
      </View>
      <Legend label={label} data={values} />
    </View>
  );
}

export function DonutChart({
  label,
  data,
}: {
  label: string;
  data: readonly ChartValue[];
}) {
  const { scheme, colors } = useTheme();
  const values = chartValues(data);
  const total = values.reduce((s, d) => s + d.value, 0);
  const size = 168;
  const stroke = 18;
  const r = (size - stroke) / 2;
  const c = size / 2;
  const circumference = 2 * Math.PI * r;
  // A hairline gap between segments, skipped when there is only one.
  const gap = values.filter((d) => d.value > 0).length > 1 ? 3 : 0;
  return (
    <View style={{ gap: 12 }}>
      <View
        {...hidden}
        style={{
          width: size,
          height: size,
          alignSelf: "center",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <Circle
            cx={c}
            cy={c}
            r={r}
            stroke={colors.border}
            strokeWidth={stroke}
            fill="none"
          />
          {values.map((d, i) => {
            const length = total > 0 ? (d.value / total) * circumference : 0;
            const start =
              total > 0
                ? (values.slice(0, i).reduce((sum, v) => sum + v.value, 0) /
                    total) *
                  circumference
                : 0;
            if (length <= 0) return null;
            return (
              <Circle
                key={i}
                cx={c}
                cy={c}
                r={r}
                fill="none"
                stroke={modulePalette(d.hue ?? "indigo", scheme).ink}
                strokeWidth={stroke}
                strokeDasharray={`${Math.max(0, length - gap)} ${circumference - Math.max(0, length - gap)}`}
                strokeDashoffset={-start}
                rotation={-90}
                origin={`${c},${c}`}
              />
            );
          })}
        </Svg>
        <View style={{ position: "absolute", alignItems: "center" }}>
          <Text
            style={[
              type.largeTitle,
              {
                color: colors.foreground,
                fontVariant: ["tabular-nums"],
              },
            ]}
          >
            {total}
          </Text>
          <Text style={[type.caption, { color: colors.mutedForeground }]}>
            total
          </Text>
        </View>
      </View>
      <Legend label={label} data={values} />
    </View>
  );
}
