// Native implementation (iOS / Android). Needs a development build: Expo Go has no WebRTC module,
// so every call here is guarded and the app falls back to the simulated session.
import { NativeModules, Platform } from 'react-native';

type LKNative = typeof import('@livekit/react-native');

let lk: LKNative | null = null;
let ready: boolean | null = null;

/** Prepare WebRTC. Returns false when the native module is missing (Expo Go). */
export function setupWebRTC(): boolean {
  if (ready !== null) return ready;
  try {
    // LiveKit's WebRTC fork registers as LKRNWebRTCModule; the upstream package as WebRTCModule.
    if (!NativeModules.LKRNWebRTCModule && !NativeModules.WebRTCModule) throw new Error('WebRTC native module missing');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    lk = require('@livekit/react-native') as LKNative;
    lk.registerGlobals();
    ready = true;
  } catch {
    lk = null;
    ready = false;
  }
  return ready;
}

export const nativeAudio = {
  async start(): Promise<void> {
    try {
      await lk?.AudioSession.startAudioSession();
    } catch {
      // The call can still connect with the default audio route.
    }
  },
  async stop(): Promise<void> {
    try {
      await lk?.AudioSession.stopAudioSession();
    } catch {
      // Already stopped.
    }
  },
  async setSpeaker(on: boolean): Promise<void> {
    if (!lk) return;
    try {
      if (Platform.OS === 'ios') {
        await lk.AudioSession.selectAudioOutput(on ? 'force_speaker' : 'default');
      } else {
        const outputs = await lk.AudioSession.getAudioOutputs();
        const want = on ? ['speaker'] : ['bluetooth', 'headset', 'earpiece'];
        const pick = want.find((o) => outputs.includes(o));
        if (pick) await lk.AudioSession.selectAudioOutput(pick);
      }
    } catch {
      // Routing is best effort.
    }
  },
};
