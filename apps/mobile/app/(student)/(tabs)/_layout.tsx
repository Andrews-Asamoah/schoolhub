import { Tabs } from "expo-router";
import {
  BookOpen,
  CalendarDays,
  Ellipsis,
  House,
  Inbox,
} from "lucide-react-native";
import { NavEntryContext } from "@/components/navigation-context";
import { PortalTabBar } from "@/components/PortalTabBar";
import { TabBarInsetProvider } from "@/components/TabBarInset";
import { tabIcon } from "@/components/tabIcon";
import { useInboxUnread } from "@/features/shared/useInboxUnread";

export default function StudentTabs() {
  const unread = useInboxUnread();
  return (
    <NavEntryContext.Provider value="tab">
      <TabBarInsetProvider>
        <Tabs
          backBehavior="history"
          tabBar={(props) => (
            <PortalTabBar
              {...props}
              preloadFromHome="/(student)/my-learning"
              hues={{
                index: "indigo",
                "my-timetable": "violet",
                "my-learning": "orange",
                "student-inbox": "sky",
                resources: "amber",
              }}
            />
          )}
          screenOptions={{ headerShown: false, lazy: true }}
        >
          <Tabs.Screen
            name="index"
            options={{
              title: "Today",
              tabBarIcon: tabIcon(House),
            }}
          />
          <Tabs.Screen
            name="my-timetable"
            options={{
              title: "Timetable",
              tabBarIcon: tabIcon(CalendarDays),
            }}
          />
          <Tabs.Screen
            name="my-learning"
            options={{
              title: "Work",
              tabBarIcon: tabIcon(BookOpen),
            }}
          />
          <Tabs.Screen
            name="student-inbox"
            options={{
              title: "Inbox",
              tabBarBadge: unread || undefined,
              tabBarIcon: tabIcon(Inbox),
            }}
          />
          <Tabs.Screen
            name="resources"
            options={{
              title: "More",
              tabBarIcon: tabIcon(Ellipsis),
            }}
          />
        </Tabs>
      </TabBarInsetProvider>
    </NavEntryContext.Provider>
  );
}
