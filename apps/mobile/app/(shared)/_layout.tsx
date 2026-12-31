import { Redirect, useLocalSearchParams, usePathname } from "expo-router";
import { portalToolHref } from "@/lib/portal-tools";
import { useSession } from "@/lib/session";

export default function SharedLayout() {
  const { activeRole } = useSession();
  const pathname = usePathname();
  const { id } = useLocalSearchParams<{ id?: string }>();
  if (!activeRole) return <Redirect href="/" />;
  if (pathname === "/messages") {
    const messagesHref = {
      teacher: "/(teacher)/teacher-messages",
      student: "/(student)/student-messages",
      guardian: "/(guardian)/guardian-messages",
    } as const;
    return <Redirect href={messagesHref[activeRole]} />;
  }
  const path =
    pathname.startsWith("/announcements/") && id
      ? `/announcements/${id}`
      : pathname;
  return <Redirect href={portalToolHref(activeRole, path)} />;
}
