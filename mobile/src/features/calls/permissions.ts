// Microphone permission for calls (C3 checks it before joining).
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from 'expo-audio';

/** Ask for the microphone when needed. 'blocked' = the user has to change it in system settings. */
export async function ensureMicrophone(): Promise<'granted' | 'blocked'> {
  try {
    const now = await getRecordingPermissionsAsync();
    if (now.granted) return 'granted';
    if (now.status === 'denied' && !now.canAskAgain) return 'blocked';
    const asked = await requestRecordingPermissionsAsync();
    return asked.granted ? 'granted' : 'blocked';
  } catch {
    // No permission module on this runtime: the media layer asks when it opens the microphone.
    return 'granted';
  }
}
