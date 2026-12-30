// Renders one side's camera in a video call (web). The native version is VideoSurface.native.tsx.
// Returns null when there is no live track (camera off, or a session without video): the caller shows
// the avatar placeholder from the mockup underneath.
import { createElement, useEffect, useRef } from 'react';
import { View, type ViewStyle } from 'react-native';

import type { VoiceSession } from '@/voice';

import { useVideoRef } from './videoTracks';

type Attachable = { attach: (el: HTMLMediaElement) => unknown; detach: (el: HTMLMediaElement) => unknown };

export function VideoSurface({ session, who, mirror, style }: { session: VoiceSession | null; who: 'local' | 'remote'; mirror?: boolean; /** Used where the session draws the picture itself (native). */ radius?: number; frame?: number; style?: ViewStyle }) {
  const ref = useVideoRef(session, who);
  const el = useRef<HTMLVideoElement | null>(null);
  const track = (ref?.publication.track ?? null) as Attachable | null;
  useEffect(() => {
    const node = el.current;
    if (!track || !node) return;
    track.attach(node);
    return () => {
      track.detach(node);
    };
  }, [track]);
  if (!track) return null;
  return (
    <View style={[{ overflow: 'hidden' }, style]}>
      {createElement('video', { ref: el, autoPlay: true, playsInline: true, muted: true, style: { width: '100%', height: '100%', objectFit: 'cover', transform: mirror ? 'scaleX(-1)' : undefined } })}
    </View>
  );
}
