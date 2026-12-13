import { fireEvent, render, screen } from "@testing-library/react-native";
import { PhotoCropper } from "@/components/PhotoCropper";

jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/theme/theme", () => {
  const actual = jest.requireActual("@/theme/theme");
  const { lightTokens } = jest.requireActual("@/theme/tokens.generated");
  return {
    ...actual,
    useTheme: () => ({
      colors: lightTokens,
      scheme: "light",
      reduceMotion: true,
    }),
  };
});

const source = { uri: "file:///photo.jpg", width: 2000, height: 1000 };

test("confirming without moving returns the centred square", async () => {
  const done = jest.fn();
  await render(
    <PhotoCropper source={source} onCancel={jest.fn()} onDone={done} />,
  );
  await fireEvent.press(screen.getByRole("button", { name: "Use photo" }));
  expect(done).toHaveBeenCalledWith({
    originX: 500,
    originY: 0,
    width: 1000,
    height: 1000,
  });
});

test("zoom buttons narrow the crop and cancel leaves without saving", async () => {
  const done = jest.fn();
  const cancel = jest.fn();
  await render(
    <PhotoCropper source={source} onCancel={cancel} onDone={done} />,
  );
  await fireEvent.press(screen.getByRole("button", { name: "Zoom in" }));
  await fireEvent.press(screen.getByRole("button", { name: "Use photo" }));
  expect(done.mock.calls[0][0].width).toBeLessThan(1000);
  await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
  expect(cancel).toHaveBeenCalledTimes(1);
});

test("renders nothing without a photo", async () => {
  await render(
    <PhotoCropper source={null} onCancel={jest.fn()} onDone={jest.fn()} />,
  );
  expect(screen.queryByText("Move and zoom")).toBeNull();
});
