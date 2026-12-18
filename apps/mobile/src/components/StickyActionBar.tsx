import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { spacing, type, useTheme } from "@/theme/theme";
import { Text } from "./Typography";

/** The screen's main action, pinned under a scrolling list. */
export function StickyActionBar({
  status,
  children,
}: {
  /** One line on what is outstanding, such as "3 unmarked". */
  status?: string;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        gap: spacing.sm,
        paddingTop: spacing.sm,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderColor: colors.border,
        backgroundColor: colors.background,
      }}
    >
      {status ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[
            type.caption,
            { color: colors.mutedForeground, textAlign: "center" },
          ]}
        >
          {status}
        </Text>
      ) : null}
      {children}
    </View>
  );
}
