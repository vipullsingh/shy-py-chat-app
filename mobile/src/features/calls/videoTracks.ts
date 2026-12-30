// Finds the camera tracks of a LiveKit-backed call so the video views can render them.
// The voice abstraction exposes the Room as `unknown`; this file is the only place that looks inside it.
import { useEffect, useState } from 'react';

import type { VoiceSession } from '@/voice';

type Room = import('livekit-client').Room;
type Participant = import('livekit-client').Participant;
type Publication = import('livekit-client').TrackPublication;

export type VideoRef = { participant: Participant; publication: Publication };

const roomOf = (session: VoiceSession | null): Room | null => (session && session.kind === 'livekit' && session.room ? (session.room as Room) : null);

function find(room: Room, who: 'local' | 'remote'): VideoRef | null {
  const participant: Participant | undefined = who === 'local' ? room.localParticipant : [...room.remoteParticipants.values()][0];
  if (!participant) return null;
  for (const publication of participant.trackPublications.values()) {
    if (publication.kind === 'video' && publication.track && !publication.isMuted) return { participant, publication };
  }
  return null;
}

const EVENTS = ['trackSubscribed', 'trackUnsubscribed', 'trackMuted', 'trackUnmuted', 'localTrackPublished', 'localTrackUnpublished', 'participantConnected', 'participantDisconnected'] as const;

/** The live camera track of this user or the other person, or null (camera off, or a session without video). */
export function useVideoRef(session: VoiceSession | null, who: 'local' | 'remote'): VideoRef | null {
  const room = roomOf(session);
  const [, bump] = useState(0);
  useEffect(() => {
    if (!room) return;
    const on = () => bump((n) => n + 1);
    const emitter = room as unknown as { on: (e: string, h: () => void) => void; off: (e: string, h: () => void) => void };
    EVENTS.forEach((e) => emitter.on(e, on));
    return () => EVENTS.forEach((e) => emitter.off(e, on));
  }, [room]);
  return room ? find(room, who) : null;
}

/** Switch between the front and back camera. Best effort: not every device has two. */
export async function flipCamera(session: VoiceSession | null, facing: 'user' | 'environment'): Promise<boolean> {
  const room = roomOf(session);
  const ref = room ? find(room, 'local') : null;
  const track = ref?.publication.track as unknown as { restartTrack?: (opts: { facingMode: string }) => Promise<void> } | undefined;
  if (!track?.restartTrack) return false;
  try {
    await track.restartTrack({ facingMode: facing });
    return true;
  } catch {
    return false;
  }
}
