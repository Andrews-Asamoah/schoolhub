import { render } from "@testing-library/react-native";
import { Text } from "react-native";
import { ListRow } from "@/components/ListRow";
import { modulePalette } from "@/theme/palette";

jest.mock("@/components/Avatar", () => ({ Avatar: () => null }));
jest.mock("@/theme/theme", () => {
  const actual = jest.requireActual("@/theme/theme");
  const { darkTokens } = jest.requireActual("@/theme/tokens.generated");
  return {
    ...actual,
    useTheme: () => ({ colors: darkTokens, scheme: "dark" }),
  };
});

function Icon({ color }: { size: number; color?: string }) {
  return <Text testID="icon">{color}</Text>;
}

test("row icons use the bright ink of the row's hue on dark screens", async () => {
  const screen = await render(
    <ListRow
      title="Clubs"
      hue="pink"
      leading={<Icon size={18} color="#000" />}
    />,
  );
  expect(
    screen.getByTestId("icon", { includeHiddenElements: true }),
  ).toHaveTextContent(modulePalette("pink", "dark").ink);
});

test("the current page is announced as selected", async () => {
  const screen = await render(
    <ListRow title="Students" selected onPress={jest.fn()} />,
  );
  expect(screen.getByRole("button", { name: "Students" })).toBeSelected();
});
