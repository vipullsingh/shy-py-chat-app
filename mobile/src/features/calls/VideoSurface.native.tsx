// Renders one side's camera in a video call (iOS / Android).
// Development build: LiveKit's native view, or null when there is no live track.
// Expo Go: the call's WebView draws the picture, so this is an empty window that tells it where.
import { createElement, useEffect, useRef, type ComponentRef, type ComponentType } from 'react';
import { View, type ViewStyle } from 'react-native';

import type { VideoRect, VoiceSession } from '@/voice';

import { useVideoRef } from './videoTracks';

type TrackViewProps = { trackRef: unknown; style?: ViewStyle; objectFit?: 'cover' | 'contain'; mirror?: boolean; zOrder?: number };
let TrackView: ComponentType<TrackViewProps> | null | undefined;

function trackView(): ComponentType<TrackViewProps> | null {
  if (TrackView !== undefined) return TrackView;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    TrackView = (require('@livekit/react-native') as { VideoTrack: ComponentType<TrackViewProps> }).VideoTrack ?? null;
  } catch {
    TrackView = null;
  }
  return TrackView;
}

function renderTrack(props: TrackViewProps) {
  const view = trackView();
  return view ? createElement(view, props) : null;
}

/** How often a window is measured, so a picture follows its tile while it is dragged. */
const FOLLOW_MS = 60;

/** An empty window: the session draws the picture over it, wherever it is on screen. */
function VideoWindow({ session, who, mirror, radius, frame, style }: { session: VoiceSession; who: 'local' | 'remote'; mirror: boolean; radius: number; frame: number; style?: ViewStyle }) {
  const box = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    let last = '';
    const measure = () =>
      box.current?.measureInWindow((x, y, width, height) => {
        if (!width || !height) return;
        const rect: VideoRect = { x, y, width, height, radius, frame, mirror };
        const key = JSON.stringify(rect);
        if (key === last) return;
        last = key;
        session.placeVideo?.(who, rect);
      });
    measure();
    const timer = setInterval(measure, FOLLOW_MS);
    return () => {
      clearInterval(timer);
      session.placeVideo?.(who, null);
    };
  }, [session, who, mirror, radius, frame]);
  return <View ref={box} collapsable={false} style={style} />;
}

export function VideoSurface({ session, who, mirror, radius = 0, frame = 0, style }: { session: VoiceSession | null; who: 'local' | 'remote'; mirror?: boolean; /** Corner radius of the picture. */ radius?: number; /** Width of the border around it. */ frame?: number; style?: ViewStyle }) {
  const ref = useVideoRef(session, who);
  if (session?.placeVideo) return <VideoWindow session={session} who={who} mirror={!!mirror} radius={radius} frame={frame} style={style} />;
  if (!ref) return null;
  const track = renderTrack({ trackRef: { participant: ref.participant, publication: ref.publication, source: ref.publication.source }, objectFit: 'cover', mirror, zOrder: who === 'local' ? 1 : 0, style: { flex: 1 } });
  return track ? <View style={[{ overflow: 'hidden' }, style]}>{track}</View> : null;
}
