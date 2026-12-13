process.env.EXPO_PUBLIC_API_URL = "https://mobile-tests.schoolhub.invalid";
jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
  multiGet: jest.fn(async (keys: string[]) => keys.map((key) => [key, null])),
  multiSet: jest.fn(async () => undefined),
  multiRemove: jest.fn(async () => undefined),
}));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));
// Native editor: tests use a plain TextInput with the same ref contract.
jest.mock("react-native-enriched-html", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { Text, TextInput } =
    jest.requireActual<typeof import("react-native")>("react-native");
  return {
    // The native viewer is replaced by its text content (tags removed).
    EnrichedText: ({ children }: { children: string }) =>
      React.createElement(Text, null, children.replace(/<[^>]+>/g, "")),
    EnrichedTextInput: ({ ref, onChangeText, accessibilityLabel }: any) => {
      const value = React.useRef("");
      React.useImperativeHandle(ref, () => ({
        getHTML: async () => `<html>\n<p>${value.current}</p>\n</html>`,
      }));
      return React.createElement(TextInput, {
        accessibilityLabel,
        testID: "message-editor",
        onChangeText: (text: string) => {
          value.current = text;
          onChangeText?.({ nativeEvent: { value: text } });
        },
      });
    },
  };
});
