import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import type { Hue } from "@/theme/palette";
import { fonts, type, useTheme } from "@/theme/theme";
import { IconChip, StatusPill } from "./ModulePrimitives";
import { Card } from "./Surface";
import { Text } from "./Typography";

type Tone = "neutral" | "success" | "warning" | "destructive" | "info";
const tones: Record<Tone, Hue> = {
  neutral: "indigo",
  success: "emerald",
  warning: "amber",
  destructive: "rose",
  info: "sky",
};

/** Compact KPI tile: icon, optional status pill, a big number and its label. */
export function StatTile({
  label,
  value,
  hint,
  icon,
  tone = "neutral",
  hue,
  delta,
  sparkline,
  onPress,
}: {
  label: string;
  value: string;
  hint?: string;
  icon?: ReactNode;
  tone?: Tone;
  hue?: Hue;
  delta?: string;
  sparkline?: ReactNode;
  onPress?: () => void;
}) {
  const { colors } = useTheme();
  const colour = hue ?? tones[tone];
  return (
    <Pressable
      accessible
      accessibilityRole={onPress ? "button" : "summary"}
      accessibilityLabel={`${label}: ${value}${hint ? `, ${hint}` : ""}`}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minWidth: 140,
        transform: [{ scale: pressed ? 0.98 : 1 }],
      })}
    >
      <Card padding={14} style={{ flex: 1, gap: 10 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          {icon ? (
            <IconChip hue={colour} size={36}>
              {icon}
            </IconChip>
          ) : null}
          {delta ? <StatusPill label={delta} hue={colour} /> : null}
        </View>
        <View style={{ gap: 2 }}>
          <Text
            style={[
              type.largeTitle,
              {
                color: colors.foreground,
                fontFamily: fonts.extrabold,
                fontVariant: ["tabular-nums"],
              },
            ]}
          >
            {value}
          </Text>
          <Text
            style={[
              type.caption,
              { color: colors.mutedForeground, fontFamily: fonts.semibold },
            ]}
          >
            {label}
          </Text>
        </View>
        {hint ? (
          <Text style={[type.caption, { color: colors.mutedForeground }]}>
            {hint}
          </Text>
        ) : null}
        {sparkline}
      </Card>
    </Pressable>
  );
}
