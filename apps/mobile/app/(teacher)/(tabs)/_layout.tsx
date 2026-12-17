import { Tabs } from "expo-router";
import {
  BookOpen,
  ClipboardCheck,
  House,
  Inbox,
  UsersRound,
} from "lucide-react-native";
import { NavEntryContext } from "@/components/navigation-context";
import { PortalTabBar } from "@/components/PortalTabBar";
import { TabBarInsetProvider } from "@/components/TabBarInset";
import { tabIcon } from "@/components/tabIcon";
import { useInboxUnread } from "@/features/shared/useInboxUnread";

export default function TeacherTabs() {
  const unread = useInboxUnread();
  return (
    <NavEntryContext.Provider value="account">
      <TabBarInsetProvider>
        <Tabs
          backBehavior="history"
          tabBar={(props) => (
            <PortalTabBar
              {...props}
              preloadFromHome="/(teacher)/teacher-classes"
              hues={{
                index: "indigo",
                "teacher-classes": "violet",
                "teacher-assess": "orange",
                "teacher-assignments": "emerald",
                "teacher-inbox": "sky",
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
            name="teacher-classes"
            options={{
              title: "Classes",
              tabBarIcon: tabIcon(UsersRound),
            }}
          />
          <Tabs.Screen
            name="teacher-assess"
            options={{
              title: "Assess",
              tabBarIcon: tabIcon(ClipboardCheck),
            }}
          />
          <Tabs.Screen
            name="teacher-assignments"
            options={{
              title: "Assignments",
              tabBarLabel: "Work",
              tabBarIcon: tabIcon(BookOpen),
            }}
          />
          <Tabs.Screen
            name="teacher-inbox"
            options={{
              title: "Inbox",
              tabBarBadge: unread || undefined,
              tabBarIcon: tabIcon(Inbox),
            }}
          />
        </Tabs>
      </TabBarInsetProvider>
    </NavEntryContext.Provider>
  );
}
