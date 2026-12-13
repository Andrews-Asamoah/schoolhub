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
import { PortalDrawerButton, useOpenPortalDrawer } from "./PortalDrawer";
import { Backdrop } from "./Backdrop";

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
  const drawer = useOpenPortalDrawer();
  const hasHeader = !!(title || left || right || drawer);
  const top = spacing.lg + (hasHeader ? 0 : insets.top);
  const bottom = Math.max(insets.bottom, bottomInset);

  return (
    <View style={[styles.fill, { backgroundColor: colors.background }]}>
      <Backdrop />
      {hasHeader ? (
        <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
          <View style={styles.bar}>
            {left ?? (drawer ? <PortalDrawerButton onPress={drawer} /> : null)}
            {title ? (
              <View style={styles.heading}>
                <Text
                  accessibilityRole="header"
                  numberOfLines={1}
                  style={[
                    drawer || right || left ? type.title : type.largeTitle,
                    { color: colors.foreground },
                  ]}
                >
                  {title}
                </Text>
                {subtitle ? (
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
          </View>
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
  header: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  bar: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  heading: { flex: 1, minWidth: 0, gap: 2 },
  action: { flexShrink: 0, maxWidth: "50%" },
  content: { paddingHorizontal: spacing.lg },
});
