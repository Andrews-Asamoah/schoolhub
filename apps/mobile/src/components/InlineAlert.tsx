import { CircleAlert, CircleCheck, TriangleAlert } from "lucide-react-native";
import type { ReactNode } from "react";
import { View } from "react-native";
import { modulePalette } from "@/theme/palette";
import { radius, spacing, type, useTheme } from "@/theme/theme";
import { Text } from "./Typography";

const tones = {
  success: { hue: "emerald", Icon: CircleCheck },
  warning: { hue: "amber", Icon: TriangleAlert },
  error: { hue: "rose", Icon: CircleAlert },
} as const;

export type AlertTone = keyof typeof tones;

/** In-page feedback. Tone is carried by the icon as well as the colour. */
export function InlineAlert({
  tone = "warning",
  children,
}: {
  tone?: AlertTone;
  children: ReactNode;
}) {
  const { scheme } = useTheme();
  const { hue, Icon } = tones[tone];
  const palette = modulePalette(hue, scheme);
  return (
    <View
      style={{
        flexDirection: "row",
        gap: spacing.sm,
        padding: spacing.md,
        borderRadius: radius.sm,
        backgroundColor: palette.tint,
      }}
    >
      <Icon size={18} color={palette.ink} accessible={false} />
      <Text
        accessibilityRole="alert"
        style={[type.body, { color: palette.ink, flex: 1 }]}
      >
        {children}
      </Text>
    </View>
  );
}
