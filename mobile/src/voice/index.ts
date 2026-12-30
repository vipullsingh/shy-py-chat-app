// Voice and video sessions. Screens never import LiveKit directly:
//
//   const session = createVoiceSession();
//   session.on('activeSpeakers', ({ identities }) => ...);
//   await session.connect(livekitUrl, token);     // url + token come from the API
//
// Every session carries real audio, or fails to connect. There is no stand-in:
//   - development build, or a browser: LiveKit over the platform's own WebRTC ('livekit');
//   - Expo Go, which has no WebRTC module: LiveKit's browser client in a WebView that
//     <VoiceHost /> keeps mounted ('webview', development only; the WebView draws the video);
//   - anything else: a session whose connect() rejects ('unavailable').
import { Platform } from 'react-native';

import { LiveKitVoiceSession } from './livekit';
import { setupWebRTC } from './platform';
import type { VoiceSession } from './types';
import { UnavailableVoiceSession } from './unavailable';
import { WebViewVoiceSession } from './webview/session';

export * from './types';
export { VoiceHost } from './VoiceHost';

/** The WebView route exists for Expo Go. Release builds always ship the native module. */
const webViewCalls = __DEV__ && Platform.OS !== 'web';

/** true when real calls can run on this device / build. */
export function voiceAvailable(): boolean {
  return setupWebRTC() || webViewCalls;
}

export function createVoiceSession(): VoiceSession {
  if (setupWebRTC()) {
    try {
      // Lazy: livekit-client touches WebRTC globals when it loads.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const lk = require('livekit-client') as typeof import('livekit-client');
      return new LiveKitVoiceSession(lk);
    } catch {
      // The client did not load: fall through.
    }
  }
  return webViewCalls ? new WebViewVoiceSession() : new UnavailableVoiceSession();
}
