import RenderHTML, { type MixedStyleDeclaration } from "react-native-render-html";
import {
  StyleSheet,
  Text,
  useWindowDimensions,
  type TextProps,
} from "react-native";

export function RichMessageText({
  body,
  html,
  ...props
}: {
  body: string;
  html?: string | null;
} & TextProps) {
  const { width } = useWindowDimensions();
  const content = html?.trim();

  if (!content) {
    return <Text {...props}>{body}</Text>;
  }

  return (
    <RenderHTML
      contentWidth={width}
      source={{ html: content }}
      baseStyle={StyleSheet.flatten(props.style) as MixedStyleDeclaration | undefined}
      tagsStyles={{
        body: { margin: 0 },
        p: { marginTop: 0, marginBottom: 8 },
        ul: { marginTop: 4, marginBottom: 8, paddingLeft: 20 },
        ol: { marginTop: 4, marginBottom: 8, paddingLeft: 20 },
        li: { marginBottom: 3 },
        blockquote: { marginVertical: 6, paddingLeft: 10 },
      }}
    />
  );
}

/**
 * Produces a plain-text inbox preview only. Rich-text parsing and display are
 * delegated to react-native-render-html.
 */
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
