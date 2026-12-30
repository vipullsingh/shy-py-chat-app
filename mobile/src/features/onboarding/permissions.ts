// The two system prompts O8 may trigger. Camera, photos and location are asked at first use, never here.
import * as Notifications from 'expo-notifications';
import { PermissionsAndroid, Platform } from 'react-native';

import { ensureMicrophone } from '@/features/calls/permissions';

/** Shows the system notification prompt. Resolves true when notifications are allowed. */
export async function requestNotifications(): Promise<boolean> {
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return true;
    const asked = await Notifications.requestPermissionsAsync();
    return asked.granted;
  } catch {
    return false;
  }
}

/** Shows the system microphone prompt. Resolves true when the microphone is allowed. */
export async function requestMicrophone(): Promise<boolean> {
  try {
    if (Platform.OS === 'web') {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      return true;
    }
    if (Platform.OS === 'android') {
      const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
      return result === PermissionsAndroid.RESULTS.GRANTED;
    }
    // iOS: the same system prompt the call screen uses, in a development build and in Expo Go alike.
    return (await ensureMicrophone()) === 'granted';
  } catch {
    return false;
  }
}
