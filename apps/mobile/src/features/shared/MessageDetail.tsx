import { useLocalSearchParams } from "expo-router";
import { Send } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { markMessageRead, sendMessage } from "@/api/shared";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { InlineAlert } from "@/components/InlineAlert";
import { Screen } from "@/components/Screen";
import { EmptyState, ErrorState } from "@/components/States";
import { SkeletonHero } from "@/components/Skeleton";
import { TextField } from "@/components/TextField";
import { Text } from "@/components/Typography";
import { formatDateTime } from "@/features/shared/format";
import { useScopedMutation } from "@/features/shared/mutations";
import { useMessagesQuery } from "@/features/shared/queries";
import { RichMessageText } from "@/features/shared/message-rich-text";
import { draftKey } from "@/lib/drafts";
import { useSession } from "@/lib/session";
import { useDraft } from "@/lib/use-draft";
import { modulePalette } from "@/theme/palette";
import { fonts, radius, spacing, type, useTheme } from "@/theme/theme";
import { sentRecipientLabel } from "./Messages";

const noReply: string = "";
const isBlank = (value: string) => !value;

/** One message, full screen, with a reply that survives leaving the screen. */
export default function MessageDetail() {
  const { id = "", folder: param } = useLocalSearchParams<{
    id: string;
    folder?: string;
  }>();
  const folder = param === "sent" ? "sent" : "inbox";
  const query = useMessagesQuery(folder);
  const message = query.data?.find((item) => item.id === id);
  const { colors, scheme } = useTheme();
  const palette = modulePalette("sky", scheme);
  const { subdomain } = useSession();
  const {
    value: reply,
    setValue: setReply,
    discard,
    restored,
  } = useDraft(draftKey(subdomain ?? "", "reply", id), noReply, isBlank);
  const send = useScopedMutation(sendMessage);
  const read = useScopedMutation((messageId: string) =>
    markMessageRead({ params: { id: messageId } }),
  );
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [composing, setComposing] = useState(false);
  const marked = useRef(false);

  useEffect(() => {
    if (
      message &&
      folder === "inbox" &&
      !marked.current &&
      message.recipients.some((recipient) => recipient.isRead === false)
    ) {
      marked.current = true;
      read.mutate(message.id);
    }
  }, [message, folder, read]);

  const to = message
    ? folder === "inbox"
      ? message.sender.id
      : message.recipients[0]?.recipientId
    : undefined;
  async function submit() {
    if (!message || !to || !reply.trim()) return;
    const subject = /^re:/i.test(message.subject)
      ? message.subject
      : `Re: ${message.subject}`;
    const body = reply.trim();
    setError("");
    try {
      await send.mutateAsync({
        request: {
          recipientIds: [to],
          subject: subject.slice(0, 160),
          body,
        },
      });
      setSent(body);
      setComposing(false);
      discard();
    } catch {
      setError("Could not send the reply. Your text is saved; try again.");
    }
  }

  return (
    <Screen title="Message" subtitle={message?.subject}>
      {query.isPending ? (
        <SkeletonHero />
      ) : query.isError && !query.data ? (
        <ErrorState
          title="Unable to load this message"
          message="Check your connection and try again."
          actionLabel="Retry"
          onAction={() => void query.refetch()}
          hue="sky"
        />
      ) : !message ? (
        <EmptyState
          title="Message not found"
          message="It may be older than the messages loaded. Go back and search for it."
          hue="sky"
        />
      ) : (
        <View style={styles.conversation}>
          <View style={[styles.person, { borderBottomColor: colors.border }]}>
            <Avatar
              name={
                folder === "inbox"
                  ? message.sender.name
                  : sentRecipientLabel(message, "School contacts")
              }
              uri={folder === "inbox" ? message.sender.image : undefined}
              size={44}
            />
            <View style={styles.meta}>
              <Text
                style={[
                  type.bodyStrong,
                  { color: colors.foreground, fontFamily: fonts.semibold },
                ]}
              >
                {folder === "inbox"
                  ? message.sender.name
                  : `To ${sentRecipientLabel(message, "school contacts")}`}
              </Text>
              <Text style={[type.caption, { color: colors.mutedForeground }]}>
                {formatDateTime(message.createdAt)}
              </Text>
            </View>
          </View>
          <View
            style={[
              styles.bubble,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                alignSelf: "flex-start",
              },
            ]}
          >
            <RichMessageText
              body={message.body}
              html={message.bodyHtml}
              style={[type.body, { color: colors.foreground }]}
            />
          </View>
          {sent ? (
            <View
              style={[
                styles.bubble,
                {
                  backgroundColor: palette.tint,
                  borderColor: palette.edge,
                  alignSelf: "flex-end",
                },
              ]}
            >
              <Text style={[type.body, { color: colors.foreground }]}>
                {sent}
              </Text>
              <Text
                style={[
                  type.caption,
                  { color: colors.mutedForeground, textAlign: "right" },
                ]}
              >
                Sent just now
              </Text>
            </View>
          ) : null}
          {error ? <InlineAlert tone="error">{error}</InlineAlert> : null}
          {composing || reply ? (
            <View style={{ gap: spacing.sm }}>
              {restored ? (
                <InlineAlert tone="warning">
                  Restored your unsent reply.
                </InlineAlert>
              ) : null}
              <TextField
                label="Your reply"
                value={reply}
                onChangeText={setReply}
                placeholder="Write a message…"
                multiline
                maxLength={10000}
                editable={!send.isPending}
              />
              <View style={styles.actions}>
                <Button
                  label="Discard"
                  variant="ghost"
                  block={false}
                  disabled={send.isPending}
                  onPress={() => {
                    discard();
                    setComposing(false);
                    setError("");
                  }}
                />
                <Button
                  label="Send"
                  block={false}
                  icon={
                    <Send
                      size={16}
                      color={colors.primaryForeground}
                      accessible={false}
                    />
                  }
                  disabled={!reply.trim()}
                  loading={send.isPending}
                  onPress={() => void submit()}
                />
              </View>
            </View>
          ) : to ? (
            <Button
              label="Reply"
              variant="secondary"
              onPress={() => setComposing(true)}
            />
          ) : null}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  conversation: { gap: spacing.lg },
  person: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingBottom: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  meta: { flex: 1, gap: 2 },
  bubble: {
    maxWidth: "92%",
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    gap: spacing.sm,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: spacing.sm,
  },
});
