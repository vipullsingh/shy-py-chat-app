// Connectivity: one source for the offline banner and for react-query's online manager.
import NetInfo from '@react-native-community/netinfo';
import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

let online = true;
const listeners = new Set<() => void>();

NetInfo.addEventListener((state) => {
  // isInternetReachable is null while unknown: treat that as online to avoid a false banner.
  const next = state.isConnected !== false && state.isInternetReachable !== false;
  if (next === online) return;
  online = next;
  onlineManager.setOnline(next);
  listeners.forEach((l) => l());
});

export const isOnline = () => online;

export function subscribeOnline(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** true while the device has a connection. Disable network actions when false. */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, isOnline, () => true);
}
