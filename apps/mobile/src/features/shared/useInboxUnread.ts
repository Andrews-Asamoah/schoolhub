import { useMessagesQuery, useNotificationsQuery } from "./queries";

/** Unread notifications plus unread messages in the loaded inbox pages. */
export function useInboxUnread() {
  const notifications = useNotificationsQuery();
  const messages = useMessagesQuery("inbox");
  return (
    (notifications.data?.unreadCount ?? 0) +
    (messages.data?.filter((message) =>
      message.recipients.some((recipient) => recipient.isRead === false),
    ).length ?? 0)
  );
}
