import { modulePalette, type Hue } from "@/theme/palette";
import { Avatar } from "./Avatar";
import { StatusPill } from "./ModulePrimitives";
import { ChevronRight } from "lucide-react-native";
import {
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/Typography";
import { fonts, spacing, type, useTheme } from "@/theme/theme";

type Props = {
  title: string;
  subtitle?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  chevron?: boolean;
  divider?: boolean;
  status?: string;
  hue?: Hue;
  /** The page the user is on: tinted, bold and announced as selected. */
  selected?: boolean;
};

export function ListRow({
  title,
  subtitle,
  leading,
  trailing,
  onPress,
  chevron,
  divider,
  status,
  hue,
  selected,
}: Props) {
  const { colors, scheme } = useTheme();
  // Bare icons sit in a tinted squircle; avatars and custom nodes pass through.
  const palette = modulePalette(hue ?? "indigo", scheme);
  const tile =
    isValidElement(leading) && leading.type !== Avatar ? (
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.tile, { backgroundColor: palette.tint }]}
      >
        {isValidElement<{ color?: string; size?: number }>(leading) &&
        typeof leading.props.size === "number"
          ? cloneElement(leading as ReactElement<{ color?: string }>, {
              color: palette.ink,
            })
          : leading}
      </View>
    ) : (
      leading
    );
  return (
    <>
      <Pressable
        accessibilityRole={onPress ? "button" : undefined}
        accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
        onPress={onPress}
        accessibilityState={selected ? { selected: true } : undefined}
        disabled={!onPress}
        style={({ pressed }) => [
          styles.row,
          selected && { backgroundColor: colors.accent },
          pressed && { backgroundColor: colors.muted, opacity: 0.85 },
        ]}
      >
        {tile}
        <View style={{ flex: 1 }}>
          <Text
            style={[
              type.bodyStrong,
              {
                color: selected ? colors.accentForeground : colors.foreground,
                fontFamily: selected ? fonts.bold : fonts.semibold,
              },
            ]}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text style={[type.caption, { color: colors.mutedForeground }]}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {status ? (
          <View style={{ maxWidth: "40%" }}>
            <StatusPill label={status} hue={hue} />
          </View>
        ) : (
          trailing
        )}
        {chevron ? (
          <ChevronRight size={18} color={colors.mutedForeground} />
        ) : null}
      </Pressable>
      {divider ? (
        <View
          style={{
            height: StyleSheet.hairlineWidth,
            backgroundColor: colors.border,
          }}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    marginHorizontal: -spacing.sm,
    borderRadius: 16,
  },
  tile: {
    width: 44,
    height: 44,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
});
