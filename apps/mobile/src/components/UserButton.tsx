import { ChevronRight } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import { useMyProfileQuery } from "@/features/shared/queries";
import { ROLE_LABELS, type MobileRole } from "@/lib/permissions";
import { fonts, radius, spacing, type, useTheme } from "@/theme/theme";
import { Avatar } from "./Avatar";
import { Text } from "./Typography";

/**
 * The signed-in user's card, as in the web sidebar: photo with an "online"
 * dot, name, e-mail and a role badge. Tapping it opens their profile.
 */
export function UserButton({
  role,
  onPress,
  active,
}: {
  role: MobileRole;
  onPress: () => void;
  /** The profile page is the current page. */
  active?: boolean;
}) {
  const { colors } = useTheme();
  const { data } = useMyProfileQuery();
  const name = data?.profile.user.name?.trim() || "Your account";
  const email = data?.profile.user.email;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open profile for ${name}`}
      accessibilityState={active ? { selected: true } : undefined}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: pressed
            ? colors.muted
            : active
              ? colors.accent
              : colors.background,
          borderColor: active ? colors.primary : colors.border,
        },
      ]}
    >
      <View>
        <Avatar name={name} uri={data?.profile.user.image} size={44} />
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.dot,
            { backgroundColor: colors.success, borderColor: colors.card },
          ]}
        />
      </View>
      <View style={styles.text}>
        <Text
          numberOfLines={1}
          style={[
            type.bodyStrong,
            { color: colors.foreground, fontFamily: fonts.bold },
          ]}
        >
          {name}
        </Text>
        <Text
          numberOfLines={1}
          style={[type.caption, { color: colors.mutedForeground }]}
        >
          {email ?? ROLE_LABELS[role]}
        </Text>
      </View>
      <View style={[styles.role, { backgroundColor: colors.accent }]}>
        <Text
          style={[
            type.caption,
            { color: colors.accentForeground, fontFamily: fonts.semibold },
          ]}
        >
          {ROLE_LABELS[role]}
        </Text>
      </View>
      <ChevronRight size={18} color={colors.mutedForeground} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 64,
    padding: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  text: { flex: 1, minWidth: 0 },
  dot: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  role: {
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
});
