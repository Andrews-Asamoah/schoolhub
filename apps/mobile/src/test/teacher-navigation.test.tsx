import { render } from "@testing-library/react-native";
import { Text } from "react-native";
import { HeaderBackButton } from "@/components/HeaderButtons";
import {
  NavEntryContext,
  type NavEntry,
} from "@/components/navigation-context";
import { router, Stack, useLocalSearchParams } from "expo-router";
import {
  act,
  renderRouter,
  screen,
  testRouter,
} from "expo-router/testing-library";
import TeacherLayout, { unstable_settings } from "../../app/(teacher)/_layout";
import TeacherTabs from "../../app/(teacher)/(tabs)/_layout";
import GuardianLayout from "../../app/(guardian)/_layout";
import GuardianTabs from "../../app/(guardian)/(tabs)/_layout";

jest.mock("@/features/shared/useInboxUnread", () => ({
  useInboxUnread: () => 0,
}));
jest.mock("@/features/teacher/RegisterSync", () => ({
  RegisterSyncProvider: ({ children }: { children: React.ReactNode }) =>
    children,
}));
jest.mock("@/features/guardian/context", () => ({
  GuardianProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("@/theme/theme", () => ({
  useTheme: () => ({
    colors: { background: "#fff", foreground: "#000" },
    reduceMotion: true,
  }),
}));
jest.mock("@/components/PortalTabBar", () => ({ PortalTabBar: () => null }));

const page = (label: string) =>
  function Page() {
    return <Text>{label}</Text>;
  };
function TestPortalTool() {
  return <Text>{useLocalSearchParams<{ tool: string }>().tool}</Text>;
}

const teacher = {
  "(teacher)/_layout": { default: TeacherLayout, unstable_settings },
  "(teacher)/(tabs)/_layout": TeacherTabs,
  "(teacher)/(tabs)/index": page("Today"),
  "(teacher)/(tabs)/teacher-classes": page("Classes"),
  "(teacher)/(tabs)/teacher-assess": page("Assess"),
  "(teacher)/(tabs)/teacher-assignments": page("Assignments"),
  "(teacher)/(tabs)/teacher-inbox": page("Inbox"),
  "(teacher)/teacher-register": page("Class Register"),
  "(teacher)/teacher-more": page("More"),
  "(teacher)/teacher-tools/_layout": () => (
    <Stack screenOptions={{ headerShown: false }} />
  ),
  "(teacher)/teacher-tools/[tool]": TestPortalTool,
};

test("teacher details are pushed over the tabs and pop back to them", async () => {
  const result = await renderRouter(teacher, {
    initialUrl: "/teacher-classes",
  });
  await act(async () =>
    router.push({
      pathname: "/(teacher)/teacher-register",
      params: { classId: "class-1" },
    }),
  );
  expect(screen.getByText("Class Register")).toBeVisible();
  expect(result.getSearchParams()).toEqual({ classId: "class-1" });
  await testRouter.back("/teacher-classes");

  await act(async () => router.push("/(teacher)/teacher-more"));
  await act(async () =>
    router.push({
      pathname: "/(teacher)/teacher-tools/[tool]",
      params: { tool: "profile" },
    }),
  );
  expect(screen.getByText("profile")).toBeVisible();
  await testRouter.back("/teacher-more");
  await testRouter.back("/teacher-classes");
  expect(router.canGoBack()).toBe(false);
});

test("a deep link to a pushed screen can go back to the tabs", async () => {
  await renderRouter(teacher, { initialUrl: "/teacher-register" });
  expect(screen.getByText("Class Register")).toBeVisible();
  expect(router.canGoBack()).toBe(true);
  await testRouter.back("/");
});

test("a detail can return to a tab without stacking a second tab bar", async () => {
  await renderRouter(
    {
      "(guardian)/_layout": GuardianLayout,
      "(guardian)/(tabs)/_layout": GuardianTabs,
      "(guardian)/(tabs)/index": page("Home"),
      "(guardian)/(tabs)/attendance-history": page("Attendance"),
      "(guardian)/(tabs)/account-fees": page("Fees"),
      "(guardian)/(tabs)/guardian-inbox": page("Inbox"),
      "(guardian)/(tabs)/guardian-more": page("More"),
      "(guardian)/ward/[id]": page("Child"),
    },
    { initialUrl: "/" },
  );
  await act(async () => router.push("/(guardian)/ward/1"));
  await act(async () =>
    router.dismissTo("/(guardian)/(tabs)/attendance-history"),
  );
  expect(screen).toHavePathname("/attendance-history");
  // Back returns to the previous tab, not to the child profile.
  await testRouter.back("/");
  expect(router.canGoBack()).toBe(false);
});

test("the app bar control follows how a screen was reached", async () => {
  const bar = async (entry: NavEntry) => {
    const view = await render(
      <NavEntryContext.Provider value={entry}>
        <HeaderBackButton />
      </NavEntryContext.Provider>,
    );
    const shown = !!screen.queryByRole("button", { name: "Go back" });
    await view.unmount();
    return shown;
  };
  expect(await bar("detail")).toBe(true);
  expect(await bar("tab")).toBe(false);
  expect(await bar("account")).toBe(false);
});
