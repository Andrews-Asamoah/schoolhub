import { router, type Href } from "expo-router";
import { ArrowLeft, LayoutGrid } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, StyleSheet } from "react-native";
import { type, useTheme } from "@/theme/theme";
import { useNavEntry } from "./navigation-context";
import { Text } from "./Typography";

/** Round 44 pt icon button used for every control in the app bar. */
export function HeaderIconButton({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress: () => void;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: pressed ? colors.muted : colors.card,
          borderColor: colors.border,
        },
      ]}
    >
      {children}
    </Pressable>
  );
}

/** Icon-only back control; falls back to `fallback` when there is no history. */
export function HeaderBackButton({ fallback = "/" }: { fallback?: Href }) {
  const { colors } = useTheme();
  const entry = useNavEntry();
  // A screen shown as a top-level tab has nothing to go back to.
  if (entry === "tab" || entry === "account") return null;
  return (
    <HeaderIconButton
      label="Go back"
      onPress={() => {
        if (router.canGoBack()) router.back();
        else router.replace(fallback);
      }}
    >
      <ArrowLeft size={20} color={colors.foreground} />
    </HeaderIconButton>
  );
}

/**
 * Teachers have no More tab, so their tabs open it from the app bar. It carries
 * a visible label because an icon alone does not say where it goes.
 */
export function AccountButton() {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="More"
      accessibilityHint="Opens teaching tools and account settings"
      hitSlop={6}
      onPress={() => router.push("/(teacher)/teacher-more" as Href)}
      style={({ pressed }) => [
        styles.labelled,
        {
          backgroundColor: pressed ? colors.muted : colors.card,
          borderColor: colors.border,
        },
      ]}
    >
      <LayoutGrid size={18} color={colors.foreground} accessible={false} />
      {/* <Text style={[type.bodyStrong, { color: colors.foreground }]}>More</Text> */}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  labelled: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
  },
  button: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
});
