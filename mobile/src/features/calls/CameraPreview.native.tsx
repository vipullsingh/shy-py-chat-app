// Own-camera preview before video is offered to the other person (C5, iOS / Android).
// Needs the WebRTC native module (development build). Expo Go has none: the sheet says there is no
// preview, and the camera turns on in the call's WebView once the other person accepts.
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { NativeModules, View, type ViewStyle } from 'react-native';

export type PreviewState = 'starting' | 'live' | 'blocked' | 'unavailable';

type Stream = { toURL: () => string; getTracks: () => { stop: () => void }[]; release?: () => void };
type WebRTC = { mediaDevices: { getUserMedia: (c: unknown) => Promise<Stream> }; RTCView: ComponentType<{ streamURL: string; objectFit?: string; mirror?: boolean; style?: ViewStyle }> };

function webrtc(): WebRTC | null {
  try {
    // LiveKit's WebRTC fork registers as LKRNWebRTCModule; the upstream package as WebRTCModule.
    if (!NativeModules.LKRNWebRTCModule && !NativeModules.WebRTCModule) return null;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@livekit/react-native-webrtc') as WebRTC;
  } catch {
    return null;
  }
}

export function CameraPreview({ onState, style, children }: { onState: (state: PreviewState) => void; style?: ViewStyle; children?: ReactNode }) {
  const [url, setUrl] = useState<string | null>(null);
  const [View_, setView] = useState<WebRTC['RTCView'] | null>(null);
  const report = useRef(onState);
  useEffect(() => {
    report.current = onState;
  });
  useEffect(() => {
    const rtc = webrtc();
    if (!rtc) {
      report.current('unavailable');
      return;
    }
    let stream: Stream | null = null;
    let alive = true;
    rtc.mediaDevices
      .getUserMedia({ video: { facingMode: 'user' }, audio: false })
      .then((s) => {
        if (!alive) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        setView(() => rtc.RTCView);
        setUrl(s.toURL());
        report.current('live');
      })
      .catch(() => report.current('blocked'));
    return () => {
      alive = false;
      stream?.getTracks().forEach((t) => t.stop());
      stream?.release?.();
    };
  }, []);
  return (
    <View style={[{ overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, style]}>
      {children}
      {url && View_ ? <View_ streamURL={url} objectFit="cover" mirror style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} /> : null}
    </View>
  );
}
