import { act, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { useOffline } from "@/lib/network-status";

const mockRemove = jest.fn();
const mockAdd = jest.fn();
let emit: (state: { isConnected: boolean }) => void = () => undefined;
jest.mock("expo-network", () => ({
  addNetworkStateListener: (listener: typeof emit) => {
    mockAdd();
    emit = listener;
    return { remove: mockRemove };
  },
  getNetworkStateAsync: async () => ({ isConnected: true }),
}));

function Probe({ id }: { id: string }) {
  return <Text testID={id}>{useOffline() ? "offline" : "online"}</Text>;
}

test("many screens share one native listener, which is released when none remain", async () => {
  const view = await render(
    <>
      <Probe id="a" />
      <Probe id="b" />
      <Probe id="c" />
    </>,
  );
  expect(mockAdd).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId("a")).toHaveTextContent("online");
  await act(async () => emit({ isConnected: false }));
  for (const id of ["a", "b", "c"])
    expect(screen.getByTestId(id)).toHaveTextContent("offline");
  await view.unmount();
  expect(mockRemove).toHaveBeenCalledTimes(1);
});
