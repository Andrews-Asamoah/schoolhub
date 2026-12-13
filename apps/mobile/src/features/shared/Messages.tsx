import { openPortalTool } from "@/lib/portal-tools";
import { Mail, Search, Send, SquarePen } from "lucide-react-native";
import { useDeferredValue, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { markMessageRead, sendMessage } from "@/api/shared";
import { Avatar } from "@/components/Avatar";
import { Dialog } from "@/components/Dialogs";
import { Button } from "@/components/Button";
import { Card } from "@/components/Surface";
import { EmptyState, ErrorState } from "@/components/States";
import { Screen } from "@/components/Screen";
import { SegmentedControl } from "@/components/SegmentedControl";
import { SkeletonRow } from "@/components/Skeleton";
import { Text } from "@/components/Typography";
import { TextField } from "@/components/TextField";
import { useScopedMutation } from "@/features/shared/mutations";
import { formatDateTime } from "@/features/shared/format";
import { useMessagesQuery } from "@/features/shared/queries";
import type { SchoolMessage } from "@/api/shared";
import { modulePalette } from "@/theme/palette";
import { RichMessageText, richMessagePreview } from "@/features/shared/message-rich-text";
import { fonts, radius, spacing, type, useTheme } from "@/theme/theme";

type Folder = "inbox" | "sent";

export default function MessagesScreen() {
  const [folder, setFolder] = useState<Folder>("inbox");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [replyOpen, setReplyOpen] = useState(false);
  const [reply, setReply] = useState("");
  const [replyError, setReplyError] = useState("");
  const [sentReply, setSentReply] = useState<string | null>(null);
  const query = useMessagesQuery(folder, useDeferredValue(search.trim()));
  const send = useScopedMutation(sendMessage);
  const read = useScopedMutation((id: string) =>
    markMessageRead({ params: { id } }),
  );
  const { colors, scheme } = useTheme();
  const palette = modulePalette("sky", scheme);
  const selected = query.data?.find((item) => item.id === selectedId);

  function resetReply() {
    setReplyOpen(false);
    setReply("");
    setReplyError("");
    setSentReply(null);
  }

  async function submitReply() {
    if (!selected || !reply.trim()) return;
    const to =
      folder === "inbox"
        ? selected.sender.id
        : selected.recipients[0]?.recipientId;
    if (!to) return;
    const subject = /^re:/i.test(selected.subject)
      ? selected.subject
      : `Re: ${selected.subject}`;
    const body = reply.trim();
    setReplyError("");
    try {
      await send.mutateAsync({
        request: {
          recipientIds: [to],
          subject: subject.slice(0, 160),
          body,
        },
      });
      setSentReply(body);
      setReplyOpen(false);
      setReply("");
    } catch {
      setReplyError(
        "Could not send the reply. Check the connection and try again.",
      );
    }
  }

  function openMessage(message: SchoolMessage) {
    resetReply();
    setSelectedId(message.id);
    if (
      folder === "inbox" &&
      message.recipients.some((recipient) => recipient.isRead === false)
    ) {
      read.mutate(message.id);
    }
  }

  return (
    <Screen
      title="Messages"
      subtitle="Your school conversations"
      right={
        <Button
          label="Compose"
          block={false}
          icon={<SquarePen size={17} color="#FFFFFF" accessible={false} />}
          onPress={() => openPortalTool("/messages-new")}
        />
      }
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
    >
      <View style={styles.content}>
        <View style={styles.folderBar}>
          <SegmentedControl
            accessibilityLabel="Message folder"
            value={folder}
            onChange={(value) => {
              setFolder(value);
              setSelectedId(null);
              resetReply();
            }}
            options={[
              { value: "inbox", label: "Inbox" },
              { value: "sent", label: "Sent" },
            ]}
          />
        </View>

        <View style={styles.search}>
          <TextField
            label="Search message history"
            value={search}
            onChangeText={(value) => {
              setSearch(value);
              setSelectedId(null);
              resetReply();
            }}
            placeholder="Search people or messages"
            icon={
              <Search
                size={18}
                color={colors.mutedForeground}
                accessible={false}
              />
            }
            returnKeyType="search"
          />
        </View>

        {read.isError ? (
          <Text
            accessibilityRole="alert"
            style={[type.caption, { color: colors.destructive }]}
          >
            We couldn&apos;t mark that message as read. Try again.
          </Text>
        ) : null}

        {query.isPending ? (
          <Card>
            <SkeletonRow />
            <SkeletonRow />
            <SkeletonRow />
          </Card>
        ) : query.isError ? (
          <ErrorState
            title="Unable to load messages"
            message="Check your connection and try again."
            actionLabel="Retry"
            onAction={() => void query.refetch()}
            hue="sky"
          />
        ) : query.data.length === 0 ? (
          <EmptyState
            title={
              search.trim()
                ? "No matching messages"
                : folder === "inbox"
                  ? "Your inbox is empty"
                  : "No sent messages"
            }
            message={
              search.trim()
                ? "Try a different name or keyword."
                : "School messages will appear here."
            }
            icon={<Mail size={32} color={colors.mutedForeground} />}
            hue="sky"
          />
        ) : (
          <Card padding={0} style={styles.inbox}>
            {query.data.map((message, index) => (
              <MessageRow
                key={message.id}
                message={message}
                folder={folder}
                divider={index < query.data.length - 1}
                onPress={() => openMessage(message)}
              />
            ))}
          </Card>
        )}

        {query.hasNextPage ? (
          <Button
            label="Load more messages"
            variant="secondary"
            loading={query.isFetchingNextPage}
            onPress={() => void query.fetchNextPage()}
          />
        ) : null}

        {selected ? (
          <Dialog
            visible
            title={selected.subject}
            onClose={() => {
              resetReply();
              setSelectedId(null);
            }}
          >
            <View style={styles.conversation}>
              <View style={styles.conversationPerson}>
                <Avatar
                  name={
                    folder === "inbox"
                      ? selected.sender.name
                      : sentRecipientLabel(selected, "School contacts")
                  }
                  uri={folder === "inbox" ? selected.sender.image : undefined}
                  size={38}
                />
                <View style={styles.conversationMeta}>
                  <Text
                    style={[
                      type.bodyStrong,
                      { color: colors.foreground, fontFamily: fonts.semibold },
                    ]}
                  >
                    {folder === "inbox"
                      ? selected.sender.name
                      : `To ${sentRecipientLabel(selected, "school contacts")}`}
                  </Text>
                  <Text style={[type.caption, { color: colors.mutedForeground }]}>
                    {formatDateTime(selected.createdAt)}
                  </Text>
                </View>
              </View>

              <View style={styles.chatCanvas}>
                <View
                  style={[
                    styles.bubble,
                    styles.incomingBubble,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <RichMessageText body={selected.body} html={selected.bodyHtml} style={[type.body, { color: colors.foreground }]} />
                  <Text
                    style={[
                      type.caption,
                      styles.bubbleTime,
                      { color: colors.mutedForeground },
                    ]}
                  >
                    {formatDateTime(selected.createdAt)}
                  </Text>
                </View>

                {sentReply ? (
                  <View
                    style={[
                      styles.bubble,
                      styles.outgoingBubble,
                      {
                        backgroundColor: palette.tint,
                        borderColor: palette.edge,
                      },
                    ]}
                  >
                    <Text style={[type.body, { color: colors.foreground }]}>
                      {sentReply}
                    </Text>
                    <Text
                      style={[
                        type.caption,
                        styles.bubbleTime,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      Sent just now
                    </Text>
                  </View>
                ) : null}
              </View>

              {replyError ? (
                <Text
                  accessibilityRole="alert"
                  style={[type.caption, { color: colors.destructive }]}
                >
                  {replyError}
                </Text>
              ) : null}

              {replyOpen ? (
                <View style={styles.composer}>
                  <TextField
                    label="Your reply"
                    value={reply}
                    onChangeText={setReply}
                    placeholder="Write a message…"
                    multiline
                    maxLength={10000}
                    editable={!send.isPending}
                  />
                  <View style={styles.composerActions}>
                    <Button
                      label="Cancel"
                      variant="ghost"
                      disabled={send.isPending}
                      onPress={resetReply}
                    />
                    <Button
                      label="Send"
                      block={false}
                      icon={<Send size={16} color="#FFFFFF" accessible={false} />}
                      disabled={!reply.trim()}
                      loading={send.isPending}
                      onPress={() => void submitReply()}
                    />
                  </View>
                </View>
              ) : folder === "inbox" || selected.recipients[0]?.recipientId ? (
                <Button
                  label="Reply"
                  variant="secondary"
                  onPress={() => {
                    setReplyError("");
                    setReplyOpen(true);
                  }}
                />
              ) : null}
            </View>
          </Dialog>
        ) : null}
      </View>
    </Screen>
  );
}

function sentRecipientLabel(message: SchoolMessage, fallback: string) {
  const count = message._count?.recipients ?? message.recipients.length;
  if (count > message.recipients.length)
    return `${count.toLocaleString()} recipients`;
  return (
    message.recipients
      .map((item) => item.recipient?.name)
      .filter(Boolean)
      .join(", ") || fallback
  );
}

function MessageRow({
  message,
  folder,
  divider,
  onPress,
}: {
  message: SchoolMessage;
  folder: Folder;
  divider: boolean;
  onPress: () => void;
}) {
  const { colors, scheme } = useTheme();
  const palette = modulePalette("sky", scheme);
  const unread =
    folder === "inbox" &&
    message.recipients.some((recipient) => recipient.isRead === false);
  const person =
    folder === "inbox" ? message.sender : message.recipients[0]?.recipient;
  const name =
    folder === "inbox"
      ? message.sender.name
      : `To ${sentRecipientLabel(message, "school contacts")}`;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[unread ? "Unread" : "", message.subject, name]
        .filter(Boolean)
        .join(", ")}
      onPress={onPress}
      android_ripple={{ color: palette.edge }}
      style={({ pressed }) => [
        styles.messageRow,
        { backgroundColor: pressed ? colors.muted : colors.card },
        divider && {
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.border,
        },
      ]}
    >
      <Avatar
        name={person?.name ?? "School contacts"}
        uri={person?.image}
        size={48}
      />
      <View style={styles.messageContent}>
        <View style={styles.messageTopLine}>
          <Text
            numberOfLines={1}
            style={[
              type.bodyStrong,
              styles.personName,
              {
                color: colors.foreground,
                fontFamily: unread ? fonts.bold : fonts.semibold,
              },
            ]}
          >
            {name}
          </Text>
          <Text
            style={[
              type.caption,
              {
                color: unread ? palette.ink : colors.mutedForeground,
                fontFamily: unread ? fonts.semibold : fonts.regular,
              },
            ]}
          >
            {formatDateTime(message.createdAt)}
          </Text>
        </View>
        <Text
          numberOfLines={1}
          style={[
            type.bodyStrong,
            { color: colors.foreground, fontFamily: unread ? fonts.bold : fonts.medium },
          ]}
        >
          {message.subject}
        </Text>
        <View style={styles.previewLine}>
          <Text
            numberOfLines={1}
            style={[
              type.caption,
              styles.preview,
              {
                color: colors.mutedForeground,
                fontFamily: unread ? fonts.medium : fonts.regular,
              },
            ]}
          >
            {richMessagePreview(message.bodyHtml ?? message.body)}
          </Text>
          {unread ? (
            <View style={[styles.unreadDot, { backgroundColor: palette.ink }]} />
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.md },
  folderBar: { marginBottom: spacing.xs },
  search: { marginBottom: spacing.xs },
  inbox: { overflow: "hidden", borderRadius: radius.xl },
  messageRow: {
    minHeight: 88,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  messageContent: { flex: 1, minWidth: 0, gap: 3 },
  messageTopLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  personName: { flex: 1 },
  previewLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  preview: { flex: 1 },
  unreadDot: { width: 9, height: 9, borderRadius: 5 },
  conversation: { gap: spacing.lg },
  conversationPerson: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingBottom: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(127,127,127,0.3)",
  },
  conversationMeta: { flex: 1, gap: 2 },
  chatCanvas: { gap: spacing.md, paddingVertical: spacing.sm },
  bubble: {
    maxWidth: "92%",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    gap: spacing.sm,
  },
  incomingBubble: { alignSelf: "flex-start", borderTopLeftRadius: 5 },
  outgoingBubble: { alignSelf: "flex-end", borderBottomRightRadius: 5 },
  bubbleTime: { textAlign: "right" },
  composer: { gap: spacing.sm },
  composerActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: spacing.sm,
  },
});
