import { createContext, useContext, useState, type ReactNode } from "react";
import { router, usePathname, type Href } from "expo-router";
import {
  Bell,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  Files,
  GraduationCap,
  Landmark,
  LockKeyhole,
  Megaphone,
  Menu,
  MessageCircle,
  ReceiptText,
  UsersRound,
  type LucideIcon,
} from "lucide-react-native";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Hue } from "@/theme/palette";
import { isActiveRoute } from "@/lib/active-route";
import { type MobileRole } from "@/lib/permissions";
import { portalToolHref } from "@/lib/portal-tools";
import { spacing, type, useTheme } from "@/theme/theme";
import { HeaderIconButton } from "./HeaderButtons";
import { ListRow } from "./ListRow";
import { ModalOverlay } from "./ModalOverlay";
import { Text } from "./Typography";
import { PlatformLogo } from "./PlatformLogo";
import { UserButton } from "./UserButton";

type LinkItem = { label: string; href: Href; icon: LucideIcon };
/** One bright colour per kind of destination, so the icons read at a glance. */
const iconHue = new Map<LucideIcon, Hue>([
  [GraduationCap, "violet"],
  [BookOpen, "orange"],
  [CalendarDays, "sky"],
  [ClipboardList, "emerald"],
  [ClipboardCheck, "teal"],
  [UsersRound, "pink"],
  [Files, "amber"],
  [Landmark, "indigo"],
  [ReceiptText, "emerald"],
  [MessageCircle, "sky"],
  [Megaphone, "amber"],
  [Bell, "rose"],
  [LockKeyhole, "teal"],
]);
const teacher: LinkItem[] = [
  {
    label: "Students",
    href: "/(teacher)/teacher-students",
    icon: GraduationCap,
  },
  { label: "Subjects", href: "/(teacher)/teacher-subjects", icon: BookOpen },
  {
    label: "Weekly timetable",
    href: "/(teacher)/teacher-timetable",
    icon: CalendarDays,
  },
  {
    label: "School reports",
    href: "/(teacher)/teacher-school-reports",
    icon: ClipboardList,
  },
  {
    label: "Report recommendations",
    href: "/(teacher)/teacher-report-review",
    icon: ClipboardCheck,
  },
  { label: "Clubs", href: "/(teacher)/teacher-clubs", icon: UsersRound },
  {
    label: "Staff documents",
    href: "/(teacher)/teacher-documents",
    icon: Files,
  },
];
const student: LinkItem[] = [
  { label: "Reports", href: "/(student)/student-reports", icon: ClipboardList },
  { label: "My subjects", href: "/(student)/student-subjects", icon: BookOpen },
  {
    label: "Classmates",
    href: "/(student)/student-classmates",
    icon: UsersRound,
  },
  {
    label: "Clubs and houses",
    href: "/(student)/student-community",
    icon: Landmark,
  },
];
const guardian: LinkItem[] = [
  {
    label: "Attendance history",
    href: "/(guardian)/attendance-history",
    icon: ClipboardCheck,
  },
  {
    label: "Absence requests",
    href: "/(guardian)/absence-requests",
    icon: Files,
  },
  {
    label: "Weekly timetable",
    href: "/(guardian)/timetable",
    icon: CalendarDays,
  },
  {
    label: "Published reports",
    href: "/(guardian)/reports",
    icon: ClipboardList,
  },
  { label: "Clubs and houses", href: "/(guardian)/more", icon: Landmark },
];
const roleItems = { teacher, student, guardian };

const DrawerContext = createContext<(() => void) | null>(null);
export const useOpenPortalDrawer = () => useContext(DrawerContext);

export function PortalDrawerProvider({
  role,
  children,
}: {
  role: MobileRole | null;
  children: ReactNode;
}) {
  const [openRole, setOpenRole] = useState<MobileRole | null>(null);
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const show = () => setOpenRole(role);
  const hide = () => setOpenRole(null);
  const menu = role
    ? [
        {
          title: role === "teacher" ? "Teaching tools" : "School tools",
          links: roleItems[role],
        },
        {
          title: "Communication",
          links: [
            {
              label: "Messages",
              href: `/(${role})/${role}-messages` as Href,
              icon: MessageCircle,
            },
            {
              label: "Announcements",
              href: portalToolHref(role, "/announcements"),
              icon: Megaphone,
            },
            {
              label: "Notifications",
              href: portalToolHref(role, "/notifications"),
              icon: Bell,
            },
          ],
        },
        {
          title: "Account",
          links: [
            ...(role === "teacher"
              ? [
                  {
                    label: "My payroll",
                    href: "/(teacher)/teacher-payroll" as const,
                    icon: ReceiptText,
                  },
                ]
              : []),
            {
              label: "Academic context",
              href: portalToolHref(role, "/academic-context"),
              icon: CalendarDays,
            },
            {
              label: "Security",
              href: portalToolHref(role, "/security"),
              icon: LockKeyhole,
            },
          ],
        },
      ]
    : [];

  return (
    <DrawerContext.Provider value={role ? show : null}>
      {children}
      {role && openRole === role ? (
        <ModalOverlay visible onDismiss={hide} placement="left">
          <View
            style={[
              styles.drawer,
              { backgroundColor: colors.card, paddingTop: insets.top },
            ]}
          >
            <ScrollView
              contentContainerStyle={{
                paddingTop: spacing.lg,
                paddingBottom: spacing.lg,
                paddingHorizontal: spacing.lg,
              }}
            >
              <PlatformLogo />
              {menu.map((section) => (
                <View key={section.title} style={styles.section}>
                  <Text
                    accessibilityRole="header"
                    style={[type.headline, { color: colors.foreground }]}
                  >
                    {section.title}
                  </Text>
                  {section.links.map(({ label, href, icon: Icon }) => (
                    <ListRow
                      key={label}
                      title={label}
                      selected={isActiveRoute(pathname, href)}
                      hue={iconHue.get(Icon) ?? "indigo"}
                      leading={<Icon size={18} color={colors.primary} />}
                      chevron
                      onPress={() => {
                        hide();
                        router.push(href);
                      }}
                    />
                  ))}
                </View>
              ))}
            </ScrollView>
            <View
              style={[
                styles.footer,
                {
                  borderTopColor: colors.border,
                  paddingBottom: Math.max(
                    insets.bottom - spacing.sm,
                    spacing.sm,
                  ),
                },
              ]}
            >
              <UserButton
                role={role}
                active={isActiveRoute(
                  pathname,
                  portalToolHref(role, "/profile"),
                )}
                onPress={() => {
                  hide();
                  router.push(portalToolHref(role, "/profile"));
                }}
              />
            </View>
          </View>
        </ModalOverlay>
      ) : null}
    </DrawerContext.Provider>
  );
}

export function PortalDrawerButton({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <HeaderIconButton label="Open navigation menu" onPress={onPress}>
      <Menu size={20} color={colors.foreground} accessible={false} />
    </HeaderIconButton>
  );
}

const styles = StyleSheet.create({
  drawer: { width: "85%", maxWidth: 352, height: "100%" },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  section: { marginTop: spacing.xxl, gap: spacing.xs },
});
