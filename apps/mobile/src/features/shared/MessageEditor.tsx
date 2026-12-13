import {
  Bold,
  Italic,
  List,
  ListOrdered,
  Strikethrough,
  TextQuote,
  Underline,
} from "lucide-react-native";
import { Component, useState, type ReactNode, type RefObject } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import {
  EnrichedTextInput,
  type EnrichedTextInputInstance,
  type OnChangeStateEvent,
} from "react-native-enriched-html";
import { Text } from "@/components/Typography";
import { messageHtmlStyle } from "@/features/shared/message-rich-text";
import { fonts, radius, spacing, type, useTheme } from "@/theme/theme";

// Only formats the API's sanitiser keeps (apps/api/src/common/rich-text.ts).
const TOOLS = [
  { key: "bold", label: "Bold", Icon: Bold, run: "toggleBold" },
  { key: "italic", label: "Italic", Icon: Italic, run: "toggleItalic" },
  {
    key: "underline",
    label: "Underline",
    Icon: Underline,
    run: "toggleUnderline",
  },
  {
    key: "strikeThrough",
    label: "Strikethrough",
    Icon: Strikethrough,
    run: "toggleStrikeThrough",
  },
  {
    key: "unorderedList",
    label: "Bulleted list",
    Icon: List,
    run: "toggleUnorderedList",
  },
  {
    key: "orderedList",
    label: "Numbered list",
    Icon: ListOrdered,
    run: "toggleOrderedList",
  },
  {
    key: "blockQuote",
    label: "Quote",
    Icon: TextQuote,
    run: "toggleBlockQuote",
  },
] as const;

/** Drops the editor's document wrapper and formatting newlines before sending. */
export function toMessageHtml(html: string) {
  return html
    .replace(/^\s*<html>\s*|\s*<\/html>\s*$/g, "")
    .replace(/>\r?\n</g, "><");
}

/**
 * The rich editor is a native view. An app build made before it was added (or
 * Expo Go) does not contain it and would crash this screen, so fall back to a
 * plain text box: the message is still sent, just without formatting.
 */
class EditorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

type Props = {
  ref: RefObject<EnrichedTextInputInstance | null>;
  length: number;
  error?: string;
  onChangeText: (text: string) => void;
  onBlur: () => void;
};

export function MessageEditor({
  ref,
  length,
  error,
  onChangeText,
  onBlur,
}: Props) {
  const { colors, accent } = useTheme();
  const [focused, setFocused] = useState(false);
  const [formats, setFormats] = useState<OnChangeStateEvent | null>(null);
  const borderColor = error
    ? colors.destructive
    : focused
      ? accent
      : colors.input;

  return (
    <View style={styles.field}>
      <View style={styles.heading}>
        <Text
          style={[
            type.caption,
            { color: colors.foreground, fontFamily: fonts.semibold },
          ]}
        >
          Message
        </Text>
        <Text
          style={[
            type.caption,
            {
              color:
                length > 10_000 ? colors.destructive : colors.mutedForeground,
            },
          ]}
        >
          {length.toLocaleString()} / 10,000
        </Text>
      </View>

      <View style={[styles.box, { borderColor, backgroundColor: colors.card }]}>
        <EditorBoundary
          fallback={
            <TextInput
              multiline
              accessibilityLabel="Message"
              placeholder="Write your message…"
              placeholderTextColor={colors.mutedForeground}
              selectionColor={accent}
              textAlignVertical="top"
              style={{ ...styles.input, color: colors.foreground }}
              onFocus={() => setFocused(true)}
              onBlur={() => {
                setFocused(false);
                onBlur();
              }}
              onChangeText={onChangeText}
            />
          }
        >
          {/* No fontFamily: only the system font has the bold and italic faces on every device. */}
          <EnrichedTextInput
            ref={ref}
            accessibilityLabel="Message"
            placeholder="Write your message…"
            placeholderTextColor={colors.mutedForeground}
            selectionColor={accent}
            cursorColor={accent}
            autoCapitalize="sentences"
            scrollEnabled
            style={{ ...styles.input, color: colors.foreground }}
            htmlStyle={messageHtmlStyle(colors, accent)}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              setFocused(false);
              onBlur();
            }}
            onChangeText={(event) => onChangeText(event.nativeEvent.value)}
            onChangeState={(event) => setFormats(event.nativeEvent)}
          />

          <ScrollView
            horizontal
            keyboardShouldPersistTaps="always"
            showsHorizontalScrollIndicator={false}
            style={[styles.toolbar, { borderTopColor: colors.border }]}
            contentContainerStyle={styles.tools}
          >
            {TOOLS.map(({ key, label, Icon, run }) => {
              const active = !!formats?.[key].isActive;
              const blocked = !!formats?.[key].isBlocking;
              return (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityState={{ selected: active, disabled: blocked }}
                  disabled={blocked}
                  onPress={() => ref.current?.[run]()}
                  style={[
                    styles.tool,
                    {
                      backgroundColor: active ? colors.accent : "transparent",
                      opacity: blocked ? 0.35 : 1,
                    },
                  ]}
                >
                  <Icon
                    size={19}
                    color={
                      active ? colors.accentForeground : colors.mutedForeground
                    }
                  />
                </Pressable>
              );
            })}
          </ScrollView>
        </EditorBoundary>
      </View>

      {error ? (
        <Text
          accessibilityRole="alert"
          style={[type.caption, { color: colors.destructive }]}
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing.xs },
  heading: { flexDirection: "row", justifyContent: "space-between" },
  box: { borderWidth: 1.5, borderRadius: radius.md, overflow: "hidden" },
  input: {
    minHeight: 180,
    maxHeight: 320,
    fontSize: 16,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  toolbar: { borderTopWidth: StyleSheet.hairlineWidth, flexGrow: 0 },
  tools: { padding: spacing.xs, gap: 2 },
  tool: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
});
