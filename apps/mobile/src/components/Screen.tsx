import type { ReactNode } from "react";
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { spacing, type, useTheme } from "@/theme/theme";
import { Text } from "./Typography";
import { useTabBarInset } from "./TabBarInset";
import { OfflineBanner } from "./OfflineBanner";
import { AccountButton, HeaderBackButton } from "./HeaderButtons";
import { useHeaderOverride, useNavEntry } from "./navigation-context";
import { ThemeButton } from "./ThemeButton";

type Props = {
  title?: string;
  subtitle?: string;
  left?: ReactNode;
  right?: ReactNode;
  children?: ReactNode;
  /** false for screens that manage their own scrolling (FlashList etc.). */
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  contentStyle?: StyleProp<ViewStyle>;
};

export function Screen({
  title,
  subtitle,
  left,
  right,
  children,
  scroll = true,
  refreshing,
  onRefresh,
  contentStyle,
}: Props) {
  const { colors, accent } = useTheme();
  const bottomInset = useTabBarInset();
  const insets = useSafeAreaInsets();
  const entry = useNavEntry();
  const override = useHeaderOverride();
  const heading = override?.title ?? title;
  const leading =
    left ??
    (entry === "account" ? (
      <AccountButton />
    ) : entry === "detail" ? (
      <HeaderBackButton />
    ) : null);
  // Top-level tabs carry the theme switch; pushed screens stay uncluttered.
  const themed = entry === "tab" || entry === "account";
  const hasHeader = !!(heading || leading || right || override || themed);
  const top = spacing.lg + (hasHeader ? 0 : insets.top);
  const bottom = Math.max(insets.bottom, bottomInset);

  return (
    <View style={[styles.fill, { backgroundColor: colors.background }]}>
      {hasHeader ? (
        <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
          <View style={styles.bar}>
            {leading}
            {heading ? (
              <View style={styles.heading}>
                <Text
                  accessibilityRole="header"
                  numberOfLines={1}
                  style={[
                    leading || right ? type.title : type.largeTitle,
                    { color: colors.foreground },
                  ]}
                >
                  {heading}
                </Text>
                {subtitle && !override ? (
                  <Text
                    numberOfLines={1}
                    style={[type.caption, { color: colors.mutedForeground }]}
                  >
                    {subtitle}
                  </Text>
                ) : null}
              </View>
            ) : (
              <View style={styles.heading} />
            )}
            {right ? <View style={styles.action}>{right}</View> : null}
            {themed ? <ThemeButton /> : null}
          </View>
          {override ? <View style={styles.below}>{override.below}</View> : null}
        </View>
      ) : null}
      {scroll ? (
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.content,
            { paddingTop: top, paddingBottom: bottom + spacing.xxxl },
            contentStyle,
          ]}
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={!!refreshing}
                onRefresh={onRefresh}
                tintColor={accent}
                progressViewOffset={top}
              />
            ) : undefined
          }
        >
          <OfflineBanner />
          {children}
        </ScrollView>
      ) : (
        <View
          style={[
            styles.fill,
            styles.content,
            { paddingTop: top, paddingBottom: bottom },
            contentStyle,
          ]}
        >
          <OfflineBanner />
          {children}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // Same column as the content, so the bar lines up on tablets.
  header: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
  },
  bar: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  heading: { flex: 1, minWidth: 0, gap: 2 },
  action: { flexShrink: 0, maxWidth: "50%" },
  below: { marginTop: spacing.md },
  // Keeps lines readable on tablets.
  content: {
    paddingHorizontal: spacing.lg,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
  },
});
