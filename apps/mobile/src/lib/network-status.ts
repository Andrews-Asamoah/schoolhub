import {
  addNetworkStateListener,
  getNetworkStateAsync,
  type NetworkState,
} from "expo-network";
import { useSyncExternalStore } from "react";

/**
 * One shared network subscription for the whole app. Every screen shows an
 * offline banner, so subscribing per screen would open several native
 * listeners at once; this keeps exactly one while anything is listening.
 */
let offline = false;
let subscription: { remove: () => void } | null = null;
const listeners = new Set<() => void>();

const isOffline = (state: Partial<NetworkState>) =>
  state.isConnected === false || state.isInternetReachable === false;

function update(next: boolean) {
  if (next === offline) return;
  offline = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    subscription = addNetworkStateListener((state) => update(isOffline(state)));
    void getNetworkStateAsync()
      .then((state) => update(isOffline(state)))
      .catch(() => undefined);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      subscription?.remove();
      subscription = null;
    }
  };
}

export const useOffline = () =>
  useSyncExternalStore(
    subscribe,
    () => offline,
    () => false,
  );
