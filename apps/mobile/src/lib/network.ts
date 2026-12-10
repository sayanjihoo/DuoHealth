import { focusManager, onlineManager } from "@tanstack/react-query";
import { addNetworkStateListener, getNetworkStateAsync, type NetworkState } from "expo-network";
import { useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";

/**
 * Offline only when the phone says it has no network at all (airplane mode, no Wi-Fi and no
 * mobile data). "Internet unreachable" is shown in the banner but does not stop requests: that
 * check is unreliable on some networks, and a wrong "offline" would freeze every screen.
 */
const isOnline = (state: NetworkState) => state.isConnected !== false;

let configured = false;

/**
 * TanStack Query learns about the network and the app returning to the foreground:
 * - offline, a screen without data waits instead of failing (LoadingState says why);
 * - when the network is back, queries that failed or went stale reload by themselves;
 * - back from the background, stale data reloads (records changed at the clinic's desk).
 */
export function configureNetwork(): void {
  if (configured) return;
  configured = true;
  onlineManager.setEventListener((setOnline) => {
    void getNetworkStateAsync()
      .then((state) => setOnline(isOnline(state)))
      .catch(() => undefined);
    const subscription = addNetworkStateListener((state) => setOnline(isOnline(state)));
    return () => subscription.remove();
  });
  if (Platform.OS !== "web") {
    // On web TanStack already listens to the page's visibility.
    focusManager.setEventListener((setFocused) => {
      const subscription = AppState.addEventListener("change", (status) =>
        setFocused(status === "active"),
      );
      return () => subscription.remove();
    });
  }
}

/** true while the phone has no network (see configureNetwork). */
export function useOffline(): boolean {
  return !useSyncExternalStore(
    (onChange) => onlineManager.subscribe(onChange),
    () => onlineManager.isOnline(),
    () => true,
  );
}
