import { openPortalTool } from "@/lib/portal-tools";
import { FlashList } from "@shopify/flash-list";
import { router, type Href } from "expo-router";
import { Mail, Search, SquarePen } from "lucide-react-native";
import { useDeferredValue, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { Card } from "@/components/Surface";
import { EmptyState, ErrorState } from "@/components/States";
import { Screen } from "@/components/Screen";
import { SegmentedControl } from "@/components/SegmentedControl";
import { SkeletonRow } from "@/components/Skeleton";
import { Text } from "@/components/Typography";
import { TextField } from "@/components/TextField";
import { formatDateTime } from "@/features/shared/format";
import { useSession } from "@/lib/session";
import { usePullRefresh } from "@/lib/use-pull-refresh";
import { useMessagesQuery } from "@/features/shared/queries";
import type { SchoolMessage } from "@/api/shared";
import { modulePalette } from "@/theme/palette";
import { richMessagePreview } from "@/features/shared/message-rich-text";
import { fonts, spacing, type, useTheme } from "@/theme/theme";

type Folder = "inbox" | "sent";

export default function MessagesScreen() {
  const [folder, setFolder] = useState<Folder>("inbox");
  const [search, setSearch] = useState("");
  const query = useMessagesQuery(folder, useDeferredValue(search.trim()));
  const pull = usePullRefresh(() => query.refetch());
  const { colors } = useTheme();
  const { activeRole } = useSession();
  const messages = query.data ?? [];

  return (
    <Screen
      scroll={false}
      title="Messages"
      subtitle="Your school conversations"
      right={
        <Button
          label="Compose"
          block={false}
          icon={
            <SquarePen
              size={17}
              color={colors.primaryForeground}
              accessible={false}
            />
          }
          onPress={() => openPortalTool("/messages-new")}
        />
      }
    >
      <FlashList
        data={query.isPending || query.isError ? [] : messages}
        keyExtractor={(message) => message.id}
        keyboardShouldPersistTaps="handled"
        refreshing={pull.refreshing}
        onRefresh={pull.onRefresh}
        onEndReachedThreshold={0.6}
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetchingNextPage)
            void query.fetchNextPage();
        }}
        ListHeaderComponent={
          <View style={styles.content}>
            <SegmentedControl
              accessibilityLabel="Message folder"
              value={folder}
              onChange={setFolder}
              options={[
                { value: "inbox", label: "Inbox" },
                { value: "sent", label: "Sent" },
              ]}
            />
            <TextField
              label="Search message history"
              value={search}
              onChangeText={setSearch}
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
            ) : messages.length === 0 ? (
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
            ) : null}
          </View>
        }
        renderItem={({ item, index }) => (
          <MessageRow
            message={item}
            folder={folder}
            divider={index < messages.length - 1}
            onPress={() => openMessage(activeRole, item.id, folder)}
          />
        )}
        ListFooterComponent={
          query.isFetchingNextPage ? (
            <SkeletonRow />
          ) : (
            <View style={{ height: spacing.xl }} />
          )
        }
      />
    </Screen>
  );
}

function openMessage(role: string | null, id: string, folder: Folder) {
  if (!role) return;
  router.push({
    pathname: `/(${role})/${role}-tools/[tool]`,
    params: { tool: "message", id, folder },
  } as Href);
}

export function sentRecipientLabel(message: SchoolMessage, fallback: string) {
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
            {
              color: colors.foreground,
              fontFamily: unread ? fonts.bold : fonts.medium,
            },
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
            <View
              style={[styles.unreadDot, { backgroundColor: palette.ink }]}
            />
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
});
