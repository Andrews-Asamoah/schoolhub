import { router, type Href } from "expo-router";
import {
  CalendarDays,
  LockKeyhole,
  UserRound,
  type LucideIcon,
} from "lucide-react-native";
import { StyleSheet, View } from "react-native";
import { ListRow } from "@/components/ListRow";
import { Surface } from "@/components/Surface";
import { Text } from "@/components/Typography";
import type { MobileRole } from "@/lib/permissions";
import { portalToolHref } from "@/lib/portal-tools";
import { modulePalette, type Hue } from "@/theme/palette";
import { spacing, type, useTheme } from "@/theme/theme";

type MenuLink = {
  label: string;
  icon: LucideIcon;
  href: Href;
  detail?: string;
  status?: string;
};

export function PortalMenu({
  title,
  links,
  hue = "indigo",
}: {
  title: string;
  links: readonly MenuLink[];
  hue?: Hue;
}) {
  const { colors, scheme } = useTheme();
  const palette = modulePalette(hue, scheme);
  return (
    <View style={styles.section}>
      <Text
        accessibilityRole="header"
        style={[type.headline, styles.heading, { color: colors.foreground }]}
      >
        {title}
      </Text>
      <Surface padding={0}>
        {links.map(({ label, detail, href, icon: Icon, status }, index) => (
          <View key={label} style={styles.row}>
            <ListRow
              title={label}
              subtitle={detail}
              hue={hue}
              status={status}
              leading={<Icon size={20} color={palette.ink} />}
              onPress={() => router.push(href)}
              chevron
              divider={index < links.length - 1}
            />
          </View>
        ))}
      </Surface>
    </View>
  );
}

export function SchoolAccountMenu({ role }: { role: MobileRole }) {
  return (
    <PortalMenu
      title="Account"
      hue="indigo"
      links={[
        {
          label: "Profile and settings",
          href: portalToolHref(role, "/profile"),
          icon: UserRound,
        },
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
      ]}
    />
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  heading: { paddingHorizontal: spacing.xs },
  row: { paddingHorizontal: spacing.md },
});
