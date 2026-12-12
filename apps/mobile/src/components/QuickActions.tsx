import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import type { Hue } from "@/theme/palette";
import { fonts, spacing, type, useTheme } from "@/theme/theme";
import { IconChip } from "./ModulePrimitives";
import { Text } from "./Typography";

export type QuickAction = {
  label: string;
  icon: ReactNode;
  hue: Hue;
  onPress: () => void;
};

/** A single row of up to four one-tap shortcuts under the hero. */
export function QuickActions({ actions }: { actions: readonly QuickAction[] }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: "row", gap: spacing.sm }}>
      {actions.slice(0, 4).map((a) => (
        <Pressable
          key={a.label}
          accessibilityRole="button"
          accessibilityLabel={a.label}
          onPress={a.onPress}
          style={({ pressed }) => ({
            flex: 1,
            minHeight: 44,
            alignItems: "center",
            gap: spacing.xs,
            transform: [{ scale: pressed ? 0.95 : 1 }],
          })}
        >
          <IconChip hue={a.hue} size={52}>
            {a.icon}
          </IconChip>
          <Text
            numberOfLines={1}
            style={[
              type.caption,
              { color: colors.foreground, fontFamily: fonts.semibold },
            ]}
          >
            {a.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
