import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { toMessageHtml } from "@/features/shared/MessageEditor";
import ComposeMessageScreen from "../../app/(shared)/messages-new";

const mockSend = jest.fn().mockResolvedValue(undefined);

jest.mock("expo-router", () => ({ router: { back: jest.fn() } }));
jest.mock("@/api/shared", () => ({ sendMessage: jest.fn() }));
jest.mock("@/features/shared/mutations", () => ({
  useScopedMutation: () => ({ mutateAsync: mockSend, isPending: false }),
}));
jest.mock("@/features/shared/queries", () => ({
  useMessageRecipientsQuery: () => ({
    data: [
      {
        id: "r1",
        name: "Ama Mensah",
        email: "ama@test.invalid",
        role: "student",
        roles: ["student"],
      },
    ],
    isPending: false,
    isError: false,
    isRefetching: false,
    refetch: jest.fn(),
  }),
}));
jest.mock("@/components/Screen", () => ({
  Screen: ({ children }: { children: unknown }) => children,
}));
jest.mock("@/components/Skeleton", () => ({ SkeletonRow: () => null }));
jest.mock("@/components/HeaderButtons", () => ({
  HeaderBackButton: () => null,
}));
jest.mock("@/theme/theme", () => ({
  ...jest.requireActual("@/theme/theme"),
  useTheme: () => ({
    scheme: "light",
    accent: "#463fd5",
    colors: jest.requireActual("@/theme/tokens.generated").lightTokens,
  }),
}));

async function pickRecipient() {
  const screen = await render(<ComposeMessageScreen />);
  await fireEvent.changeText(screen.getByLabelText("Search people"), "am");
  await fireEvent.press(screen.getByLabelText("Ama Mensah, student"));
  // Clearing the search must not block sending.
  await fireEvent.changeText(screen.getByLabelText("Search people"), "");
  await fireEvent.changeText(screen.getByLabelText("Subject"), "Sports day");
  return screen;
}

test("shows why an empty message cannot be sent", async () => {
  const screen = await pickRecipient();
  await fireEvent.press(screen.getByLabelText("Send message · 1"));
  expect(await screen.findByText("Enter a message.")).toBeVisible();
  expect(mockSend).not.toHaveBeenCalled();
});

test("sends the editor's HTML to the selected recipient", async () => {
  const screen = await pickRecipient();
  await fireEvent.changeText(
    screen.getByTestId("message-editor"),
    "See you Friday",
  );
  await fireEvent.press(screen.getByLabelText("Send message · 1"));
  await waitFor(() =>
    expect(mockSend).toHaveBeenCalledWith({
      request: {
        subject: "Sports day",
        body: "See you Friday",
        bodyHtml: "<p>See you Friday</p>",
        recipientIds: ["r1"],
      },
    }),
  );
});

test("removes the document wrapper but keeps line breaks", () => {
  expect(toMessageHtml("<html>\n<p>One</p>\n<br>\n<p>Two</p>\n</html>")).toBe(
    "<p>One</p><br><p>Two</p>",
  );
});
