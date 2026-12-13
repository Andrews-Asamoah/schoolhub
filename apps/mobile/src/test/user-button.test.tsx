import { fireEvent, render, screen } from "@testing-library/react-native";
import { UserButton } from "@/components/UserButton";

const mockProfile = jest.fn();
jest.mock("@/features/shared/queries", () => ({
  useMyProfileQuery: () => mockProfile(),
}));
jest.mock("@/components/Avatar", () => ({ Avatar: () => null }));
jest.mock("@/theme/theme", () => {
  const actual = jest.requireActual("@/theme/theme");
  const { lightTokens } = jest.requireActual("@/theme/tokens.generated");
  return {
    ...actual,
    useTheme: () => ({ colors: lightTokens, scheme: "light" }),
  };
});

test("shows the signed-in user's name, e-mail and role, and opens the profile", async () => {
  mockProfile.mockReturnValue({
    data: {
      profile: {
        user: { name: "Ama Mensah", email: "ama@school.test", image: null },
      },
    },
  });
  const open = jest.fn();
  await render(<UserButton role="teacher" onPress={open} />);
  expect(screen.getByText("Ama Mensah")).toBeVisible();
  expect(screen.getByText("ama@school.test")).toBeVisible();
  expect(screen.getByText("Teacher")).toBeVisible();
  await fireEvent.press(
    screen.getByRole("button", { name: "Open profile for Ama Mensah" }),
  );
  expect(open).toHaveBeenCalledTimes(1);
});

test("falls back to the role while the profile is still loading", async () => {
  mockProfile.mockReturnValue({ data: undefined });
  await render(<UserButton role="guardian" onPress={jest.fn()} />);
  expect(screen.getByText("Your account")).toBeVisible();
  expect(screen.getAllByText("Guardian").length).toBeGreaterThan(0);
});
