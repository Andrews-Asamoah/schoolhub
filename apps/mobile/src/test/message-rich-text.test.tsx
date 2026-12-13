import { render, screen } from "@testing-library/react-native";
import {
  richMessagePreview,
  RichMessageText,
} from "@/features/shared/message-rich-text";
import { MessageEditor } from "@/features/shared/MessageEditor";
import { createRef } from "react";

jest.mock("@/theme/theme", () => ({
  ...jest.requireActual("@/theme/theme"),
  useTheme: () => ({
    scheme: "light",
    accent: "#463fd5",
    colors: jest.requireActual("@/theme/tokens.generated").lightTokens,
  }),
}));

test("a message with HTML is shown by the rich-text view, otherwise as plain text", async () => {
  const view = await render(
    <RichMessageText
      body="Hello Room 2"
      html="<p>Hello <strong>Room 2</strong></p>"
    />,
  );
  expect(screen.getByText("Hello Room 2")).toBeVisible();
  await view.rerender(<RichMessageText body="Plain only" html={null} />);
  expect(screen.getByText("Plain only")).toBeVisible();
  await view.rerender(<RichMessageText body="Blank html" html="   " />);
  expect(screen.getByText("Blank html")).toBeVisible();
});

test("inbox previews are plain single-line text", () => {
  expect(
    richMessagePreview("<p>One &amp; two</p><ul><li>Three</li></ul>"),
  ).toBe("One & two Three");
});

test("if the native editor is unavailable the message can still be typed as plain text", async () => {
  const lib = jest.requireMock("react-native-enriched-html");
  const original = lib.EnrichedTextInput;
  lib.EnrichedTextInput = () => {
    throw new Error(
      "View config not found for component EnrichedTextInputView",
    );
  };
  const spy = jest.spyOn(console, "error").mockImplementation(() => undefined);
  const change = jest.fn();
  await render(
    <MessageEditor
      ref={createRef()}
      length={0}
      onChangeText={change}
      onBlur={jest.fn()}
    />,
  );
  const { fireEvent } = jest.requireActual("@testing-library/react-native");
  await fireEvent.changeText(screen.getByLabelText("Message"), "Still works");
  expect(change).toHaveBeenCalledWith("Still works");
  lib.EnrichedTextInput = original;
  spy.mockRestore();
});
