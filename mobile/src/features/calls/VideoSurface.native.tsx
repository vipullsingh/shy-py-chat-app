// Renders one side's camera in a video call (iOS / Android development builds).
// Returns null when there is no live track or the LiveKit native module is missing (Expo Go).
import { createElement, type ComponentType } from 'react';
import { View, type ViewStyle } from 'react-native';

import type { VoiceSession } from '@/voice';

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

export function VideoSurface({ session, who, mirror, style }: { session: VoiceSession | null; who: 'local' | 'remote'; mirror?: boolean; style?: ViewStyle }) {
  const ref = useVideoRef(session, who);
  if (!ref) return null;
  const track = renderTrack({ trackRef: { participant: ref.participant, publication: ref.publication, source: ref.publication.source }, objectFit: 'cover', mirror, zOrder: who === 'local' ? 1 : 0, style: { flex: 1 } });
  return track ? <View style={[{ overflow: 'hidden' }, style]}>{track}</View> : null;
}
