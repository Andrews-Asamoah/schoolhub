import { Tabs } from "expo-router";
import {
  CircleDollarSign,
  ClipboardCheck,
  Ellipsis,
  House,
  Inbox,
} from "lucide-react-native";
import { NavEntryContext } from "@/components/navigation-context";
import { PortalTabBar } from "@/components/PortalTabBar";
import { TabBarInsetProvider } from "@/components/TabBarInset";
import { tabIcon } from "@/components/tabIcon";
import { useInboxUnread } from "@/features/shared/useInboxUnread";

export default function GuardianTabs() {
  const unread = useInboxUnread();
  return (
    <NavEntryContext.Provider value="tab">
      <TabBarInsetProvider>
        <Tabs
          backBehavior="history"
          tabBar={(props) => (
            <PortalTabBar
              {...props}
              preloadFromHome="/(guardian)/attendance-history"
              hues={{
                index: "indigo",
                "attendance-history": "violet",
                "account-fees": "emerald",
                "guardian-inbox": "sky",
                "guardian-more": "amber",
              }}
            />
          )}
          screenOptions={{ headerShown: false, lazy: true }}
        >
          <Tabs.Screen
            name="index"
            options={{
              title: "Home",
              tabBarIcon: tabIcon(House),
            }}
          />
          <Tabs.Screen
            name="attendance-history"
            options={{
              title: "Attendance",
              tabBarIcon: tabIcon(ClipboardCheck),
            }}
          />
          <Tabs.Screen
            name="account-fees"
            options={{
              title: "Fees",
              tabBarIcon: tabIcon(CircleDollarSign),
            }}
          />
          <Tabs.Screen
            name="guardian-inbox"
            options={{
              title: "Inbox",
              tabBarBadge: unread || undefined,
              tabBarIcon: tabIcon(Inbox),
            }}
          />
          <Tabs.Screen
            name="guardian-more"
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
