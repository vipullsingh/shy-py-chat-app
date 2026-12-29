// The call service: on Android a foreground service that keeps calls and live rooms alive in
// the background (android/); on both platforms the "on a phone call" signal (ios/ uses the
// system call observer and has not been compiled yet). iOS keeps audio alive through the
// `audio` and `voip` background modes in app.json. Use it through src/voice/callService.ts.
import { requireOptionalNativeModule, type EventSubscription } from 'expo-modules-core';

type CallServiceNative = {
  start(title: string, text: string, channel: string): boolean;
  stop(): void;
  addListener(event: 'onPhoneCall', listener: (e: { active: boolean }) => void): EventSubscription;
};

/** null on the web, in Expo Go, and in a build made before this module was added. */
export default requireOptionalNativeModule<CallServiceNative>('ShyPyCallService');
