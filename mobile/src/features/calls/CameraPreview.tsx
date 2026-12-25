// Own-camera preview before video is offered to the other person (C5, web). Nothing is sent:
// the stream is opened locally and stopped when the preview closes.
// The native version is CameraPreview.native.tsx.
import { createElement, useEffect, useRef, type ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';

export type PreviewState = 'starting' | 'live' | 'blocked' | 'unavailable';

export function CameraPreview({ onState, style, children }: { onState: (state: PreviewState) => void; style?: ViewStyle; /** Placeholder shown under the picture. */ children?: ReactNode }) {
  const el = useRef<HTMLVideoElement | null>(null);
  const report = useRef(onState);
  useEffect(() => {
    report.current = onState;
  });
  useEffect(() => {
    let stream: MediaStream | null = null;
    let alive = true;
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!media?.getUserMedia) {
      report.current('unavailable');
      return;
    }
    media
      .getUserMedia({ video: { facingMode: 'user' }, audio: false })
      .then((s) => {
        if (!alive) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        if (el.current) el.current.srcObject = s;
        report.current('live');
      })
      .catch((e: { name?: string }) => report.current(e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? 'blocked' : 'unavailable'));
    return () => {
      alive = false;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  return (
    <View style={[{ overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, style]}>
      {children}
      {createElement('video', { ref: el, autoPlay: true, playsInline: true, muted: true, style: { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' } })}
    </View>
  );
}
