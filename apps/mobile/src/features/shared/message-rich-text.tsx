import { EnrichedText } from "react-native-enriched-html";
import { StyleSheet, Text, type TextProps, type TextStyle } from "react-native";
import { useTheme } from "@/theme/theme";

/**
 * Styles shared by the message editor and the message viewer, so a message
 * looks the same while it is written and when it is read.
 */
export function messageHtmlStyle(
  colors: { foreground: string; mutedForeground: string },
  accent: string,
) {
  return {
    ul: { bulletColor: colors.foreground, marginLeft: 8 },
    ol: { markerColor: colors.foreground, marginLeft: 8 },
    blockquote: { borderColor: accent, color: colors.mutedForeground },
  };
}

/** Plain text for messages without HTML; the native rich-text view otherwise. */
export function RichMessageText({
  body,
  html,
  style,
  ...props
}: {
  body: string;
  html?: string | null;
} & TextProps) {
  const { colors, accent } = useTheme();
  const content = html?.trim();

  if (!content) {
    return (
      <Text style={style} {...props}>
        {body}
      </Text>
    );
  }

  return (
    <EnrichedText
      selectable
      style={StyleSheet.flatten(style) as TextStyle | undefined}
      htmlStyle={messageHtmlStyle(colors, accent)}
    >
      {content}
    </EnrichedText>
  );
}

/** Plain-text inbox preview; the rich text itself is displayed natively. */
export function richMessagePreview(value: string) {
  return value
    .replace(/<br\s*\/?\s*>/gi, " ")
    .replace(/<\/(p|li|div|h[1-6])>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}
