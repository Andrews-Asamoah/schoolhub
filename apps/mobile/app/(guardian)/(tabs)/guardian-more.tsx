import {
  CalendarDays,
  ClipboardList,
  Files,
  Landmark,
  UsersRound,
} from "lucide-react-native";
import { View } from "react-native";
import { PortalMenu, SchoolAccountMenu } from "@/components/PortalMenu";
import { Screen } from "@/components/Screen";
import { spacing } from "@/theme/theme";

export default function GuardianMoreScreen() {
  return (
    <Screen title="More">
      <View style={{ gap: spacing.xl }}>
        <PortalMenu
          title="My children"
          hue="violet"
          links={[
            {
              label: "Children",
              href: "/(guardian)/family",
              icon: UsersRound,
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
            {
              label: "Clubs and houses",
              href: "/(guardian)/more",
              icon: Landmark,
            },
          ]}
        />
        <SchoolAccountMenu role="guardian" />
      </View>
    </Screen>
  );
}
