import { fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { HeaderBackButton } from "@/components/HeaderButtons";

jest.mock("expo-router", () => ({
  router: { canGoBack: jest.fn(), back: jest.fn(), replace: jest.fn() },
}));
jest.mock("@/theme/theme", () => {
  const actual = jest.requireActual("@/theme/theme");
  const { lightTokens } = jest.requireActual("@/theme/tokens.generated");
  return {
    ...actual,
    useTheme: () => ({ colors: lightTokens, scheme: "light" }),
  };
});

test("back goes back when there is history", async () => {
  jest.mocked(router.canGoBack).mockReturnValue(true);
  await render(<HeaderBackButton fallback="/(student)/(tabs)" />);
  await fireEvent.press(screen.getByRole("button", { name: "Go back" }));
  expect(router.back).toHaveBeenCalledTimes(1);
  expect(router.replace).not.toHaveBeenCalled();
});

test("back falls back to the given route when the stack is empty", async () => {
  jest.mocked(router.canGoBack).mockReturnValue(false);
  await render(<HeaderBackButton fallback="/(student)/(tabs)" />);
  await fireEvent.press(screen.getByRole("button", { name: "Go back" }));
  expect(router.replace).toHaveBeenCalledWith("/(student)/(tabs)");
});
