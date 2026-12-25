// Voice and video sessions. Screens never import LiveKit directly:
//
//   const session = createVoiceSession();
//   session.on('activeSpeakers', ({ identities }) => ...);
//   await session.connect(livekitUrl, token);     // url + token come from the API
//
// A real LiveKit session is returned when WebRTC is available (development build, or a browser).
// Otherwise a SimulatedVoiceSession keeps the UI working without audio (Expo Go).
import { LiveKitVoiceSession } from './livekit';
import { setupWebRTC } from './platform';
import { SimulatedVoiceSession } from './simulated';
import type { VoiceSession } from './types';

export * from './types';
export { SimulatedVoiceSession } from './simulated';

/** true when real calls can run on this device / build. */
export function voiceAvailable(): boolean {
  return setupWebRTC();
}

export function createVoiceSession(opts: { simulate?: boolean } = {}): VoiceSession {
  if (!opts.simulate && setupWebRTC()) {
    try {
      // Lazy: livekit-client touches WebRTC globals when it loads.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const lk = require('livekit-client') as typeof import('livekit-client');
      return new LiveKitVoiceSession(lk);
    } catch {
      // Fall through to the simulated session.
    }
  }
  return new SimulatedVoiceSession();
}
