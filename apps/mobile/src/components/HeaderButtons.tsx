import { router, type Href } from "expo-router";
import { ArrowLeft, UserRound } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, StyleSheet } from "react-native";
import { useTheme } from "@/theme/theme";
import { useNavEntry } from "./navigation-context";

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

/** Teachers have no More tab, so their tabs open it from the app bar. */
export function AccountButton() {
  const { colors } = useTheme();
  return (
    <HeaderIconButton
      label="Account and more"
      onPress={() => router.push("/(teacher)/teacher-more" as Href)}
    >
      <UserRound size={20} color={colors.foreground} />
    </HeaderIconButton>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
});
