// The two system prompts O8 may trigger. Camera, photos and location are asked at first use, never here.
import * as Notifications from 'expo-notifications';
import { NativeModules, PermissionsAndroid, Platform } from 'react-native';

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
    // iOS: the WebRTC module owns the microphone prompt. It is missing in Expo Go, where calls are
    // simulated anyway: the first real call asks again.
    if (!NativeModules.WebRTCModule) return false;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { permissions } = require('@livekit/react-native-webrtc') as typeof import('@livekit/react-native-webrtc');
    const result: unknown = await permissions.request({ name: 'microphone' });
    return result === true || result === permissions.RESULT.GRANTED;
  } catch {
    return false;
  }
}
