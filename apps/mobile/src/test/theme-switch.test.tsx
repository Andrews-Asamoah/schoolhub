import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { Text } from "react-native";
import { ThemeButton } from "@/components/ThemeButton";
import { THEME_KEY, ThemeProvider, useTheme } from "@/theme/theme";

jest.mock("@/components/Dialogs", () => ({
  Dialog: ({ children }: { children: React.ReactNode }) => children,
}));

function Scheme() {
  return <Text>scheme:{useTheme().scheme}</Text>;
}
const app = (
  <ThemeProvider>
    <ThemeButton />
    <Scheme />
  </ThemeProvider>
);

test("a chosen theme applies at once and is remembered", async () => {
  await render(app);
  await fireEvent.press(
    screen.getByRole("button", { name: "Theme: Match device" }),
  );
  await fireEvent.press(screen.getByRole("radio", { name: "Dark" }));
  expect(screen.getByText("scheme:dark")).toBeTruthy();
  expect(AsyncStorage.setItem).toHaveBeenCalledWith(THEME_KEY, "dark");
});

test("the saved theme is restored on launch", async () => {
  jest.mocked(AsyncStorage.getItem).mockResolvedValueOnce("dark");
  await render(app);
  await waitFor(() => expect(screen.getByText("scheme:dark")).toBeTruthy());
});
