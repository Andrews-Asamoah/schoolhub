import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Linking } from "react-native";
import ChildrenScreen from "../../app/(guardian)/family";
import FeesScreen from "../../app/(guardian)/(tabs)/account-fees";

const mockUseGuardian = jest.fn();
const mockUseWardFeesQuery = jest.fn();
const mockPush = jest.fn();
const mockSelectWard = jest.fn();
const mockRefetch = jest.fn();
const mockShow = jest.fn();
jest.mock("@/lib/session", () => ({
  useSession: () => ({ subdomain: "north-school" }),
}));
jest.mock("@/components/Toast", () => ({
  useToast: () => ({ show: mockShow }),
}));
jest.mock("@/components/Button", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { Pressable, Text } =
    jest.requireActual<typeof import("react-native")>("react-native");
  return {
    Button: ({ label, onPress }: { label: string; onPress: () => void }) =>
      React.createElement(
        Pressable,
        { onPress },
        React.createElement(Text, null, label),
      ),
  };
});

jest.mock("@/features/guardian/context", () => ({
  useGuardian: () => mockUseGuardian(),
}));
jest.mock("@/features/guardian/queries", () => ({
  useWardFeesQuery: (...args: unknown[]) => mockUseWardFeesQuery(...args),
}));
jest.mock("@/features/guardian/WardSwitcher", () => ({
  WardSwitcher: () => null,
}));
jest.mock("expo-router", () => ({
  router: { push: (...args: unknown[]) => mockPush(...args) },
}));
jest.mock("@/components/Screen", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { Pressable, Text, View } =
    jest.requireActual<typeof import("react-native")>("react-native");
  return {
    Screen: ({
      title,
      children,
      onRefresh,
    }: {
      title: string;
      children: ReactNode;
      onRefresh?: () => void;
    }) =>
      React.createElement(
        View,
        null,
        React.createElement(Text, null, title),
        onRefresh
          ? React.createElement(
              Pressable,
              { onPress: onRefresh },
              React.createElement(Text, null, "Refresh"),
            )
          : null,
        children,
      ),
  };
});
jest.mock("@/components/Surface", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");
  return {
    Card: ({ children }: { children: ReactNode }) =>
      React.createElement(View, null, children),
  };
});
jest.mock("@/components/States", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { Pressable, Text, View } =
    jest.requireActual<typeof import("react-native")>("react-native");
  const State = ({
    title,
    actionLabel,
    onAction,
  }: {
    title: string;
    actionLabel?: string;
    onAction?: () => void;
  }) =>
    React.createElement(
      View,
      null,
      React.createElement(Text, null, title),
      actionLabel
        ? React.createElement(
            Pressable,
            { onPress: onAction },
            React.createElement(Text, null, actionLabel),
          )
        : null,
    );
  return { EmptyState: State, ErrorState: State };
});
jest.mock("@/components/ListRow", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { Pressable, Text } =
    jest.requireActual<typeof import("react-native")>("react-native");
  return {
    ListRow: ({
      title,
      subtitle,
      onPress,
    }: {
      title: string;
      subtitle?: string;
      onPress?: () => void;
    }) =>
      React.createElement(
        Pressable,
        { onPress },
        React.createElement(Text, null, title),
        subtitle ? React.createElement(Text, null, subtitle) : null,
      ),
  };
});
jest.mock("@/components/Skeleton", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { Text } =
    jest.requireActual<typeof import("react-native")>("react-native");
  return { SkeletonRow: () => React.createElement(Text, null, "Loading") };
});
jest.mock("@/theme/theme", () => ({
  spacing: { lg: 16 },
  type: { caption: {}, display: {}, headline: {} },
  useTheme: () => ({
    colors: {
      foreground: "#101010",
      mutedForeground: "#555555",
      primary: "#4338ca",
    },
  }),
}));

const child = {
  id: "ward-1",
  studentId: "student-1",
  admissionNumber: "A-001",
  profile: {
    firstName: "Ama",
    otherNames: null,
    lastName: "Mensah",
  },
  class: { id: "class-1", name: "Primary 4" },
};

const statement = {
  closingBalance: "120.00",
  entries: [],
  ageing: {
    notDue: "120.00",
    days0To30: "0",
    days31To60: "0",
    days61To90: "0",
    days90Plus: "0",
  },
  unallocatedCredit: "0",
};

beforeEach(() => {
  mockUseGuardian.mockReset();
  mockUseWardFeesQuery.mockReset();
  mockPush.mockReset();
  mockSelectWard.mockReset();
  mockRefetch.mockReset();
  mockShow.mockReset();
  delete process.env.EXPO_PUBLIC_PORTAL_ORIGIN;
});

test("children loading and failure states offer retry", async () => {
  mockUseGuardian.mockReturnValue({
    wards: [],
    activeWard: null,
    selectWard: mockSelectWard,
    isPending: true,
    isError: false,
    refetch: mockRefetch,
  });
  const { rerender } = await render(<ChildrenScreen />);
  expect(screen.getAllByText("Loading")).toHaveLength(2);

  mockUseGuardian.mockReturnValue({
    wards: [],
    activeWard: null,
    selectWard: mockSelectWard,
    isPending: false,
    isError: true,
    refetch: mockRefetch,
  });
  await rerender(<ChildrenScreen />);
  expect(screen.getByText("Unable to load your children")).toBeVisible();
  fireEvent.press(screen.getByText("Retry"));
  expect(mockRefetch).toHaveBeenCalledTimes(1);
});

test("selecting a child opens the child's profile", async () => {
  mockUseGuardian.mockReturnValue({
    wards: [child],
    activeWard: child,
    selectWard: mockSelectWard,
    isPending: false,
    isError: false,
    refetch: mockRefetch,
  });
  await render(<ChildrenScreen />);
  fireEvent.press(screen.getByText("Ama Mensah"));
  expect(mockSelectWard).toHaveBeenCalledWith("ward-1");
  expect(mockPush).toHaveBeenCalledWith("/(guardian)/ward/ward-1");
});

test("fee screen renders the view-only balance for the selected child", async () => {
  mockUseGuardian.mockReturnValue({ activeWard: child });
  mockUseWardFeesQuery.mockReturnValue({
    data: statement,
    isPending: false,
    isError: false,
    isRefetching: false,
    refetch: mockRefetch,
  });
  await render(<FeesScreen />);
  expect(screen.getByText("Current balance")).toBeVisible();
  expect(screen.getByRole("header", { name: /120/ })).toBeVisible();
  expect(screen.getByText(/reference only/i)).toBeVisible();
  expect(screen.queryByText("Open fees in web portal")).toBeNull();
});

test("guardian fees opens the configured portal without carrying child data", async () => {
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  process.env.EXPO_PUBLIC_PORTAL_ORIGIN = "https://app.schoolhub.example";
  mockUseGuardian.mockReturnValue({ activeWard: child });
  mockUseWardFeesQuery.mockReturnValue({
    data: statement,
  });
  try {
    await render(<FeesScreen />);
    await fireEvent.press(screen.getByText("Open fees in web portal"));
    expect(open).toHaveBeenCalledWith(
      "https://app.schoolhub.example/login?school=north-school&continue=guardian-fees",
    );
  } finally {
    open.mockRestore();
  }
});
