import { focusManager, onlineManager } from "@tanstack/react-query";
import { addNetworkStateListener } from "expo-network";
import { AppState } from "react-native";

/**
 * React Query only knows about browser focus and connectivity by default. Tell
 * it when the app returns to the foreground or reconnects so stale data reloads.
 */
export function connectQueryLifecycle() {
  focusManager.setEventListener((setFocused) => {
    const subscription = AppState.addEventListener("change", (state) =>
      setFocused(state === "active"),
    );
    return () => subscription.remove();
  });
  onlineManager.setEventListener((setOnline) => {
    const subscription = addNetworkStateListener((state) =>
      setOnline(state.isConnected !== false),
    );
    return () => subscription.remove();
  });
}
