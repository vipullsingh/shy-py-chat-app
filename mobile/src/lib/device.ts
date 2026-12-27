// Registers this phone with the server (P8/P9): its model for the "active devices" list and, when
// notifications are allowed, its native push token (APNs or FCM) so pushes can reach it.
// Expo Go on Android and the web have no remote push: the device is still registered, without a token.
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { api } from '@/api/client';
import { useAuth } from '@/state/auth';

async function pushToken(): Promise<string> {
  if (Platform.OS === 'web' || !Device.isDevice) return '';
  try {
    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) return '';
    const token = await Notifications.getDevicePushTokenAsync();
    return typeof token.data === 'string' ? token.data : '';
  } catch {
    return ''; // no push service on this build (Expo Go, emulator without Play services)
  }
}

let inFlight: Promise<void> | null = null;

/** Tells the server about this device. Safe to call often: the server updates the same row. */
export function registerDevice(token?: string): Promise<void> {
  inFlight ??= (async () => {
    try {
      const platform = Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'web';
      await api.post('/devices', {
        platform,
        pushToken: token ?? (await pushToken()),
        model: [Device.manufacturer, Device.modelName].filter(Boolean).join(' ').slice(0, 100),
        appVersion: Constants.expoConfig?.version ?? '',
      });
    } catch {
      // Not fatal: the next app start or token change tries again.
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/** Registers once the person is signed in, and again whenever the push service rolls the token. */
export function useDeviceRegistration() {
  const signedIn = useAuth((s) => s.status === 'signedIn');
  useEffect(() => {
    if (!signedIn) return;
    void registerDevice();
    if (Platform.OS === 'web') return;
    const sub = Notifications.addPushTokenListener((token) => {
      if (typeof token.data === 'string') void registerDevice(token.data);
    });
    return () => sub.remove();
  }, [signedIn]);
}
