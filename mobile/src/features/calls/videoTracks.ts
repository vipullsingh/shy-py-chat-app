// Finds the camera tracks of a LiveKit-backed call so the video views can render them.
// The voice abstraction exposes the Room as `unknown`; this file is the only place that looks inside it.
import { useSyncExternalStore } from 'react';

import type { VoiceSession } from '@/voice';

type Room = import('livekit-client').Room;
type Participant = import('livekit-client').Participant;
type Publication = import('livekit-client').TrackPublication;

export type VideoRef = { participant: Participant; publication: Publication };

const roomOf = (session: VoiceSession | null): Room | null => (session && session.kind === 'livekit' && session.room ? (session.room as Room) : null);

// One VideoRef per publication, so asking twice without a change in between gives the same object.
const refs = new WeakMap<Publication, VideoRef>();

function find(room: Room, who: 'local' | 'remote'): VideoRef | null {
  const participant: Participant | undefined = who === 'local' ? room.localParticipant : [...room.remoteParticipants.values()][0];
  if (!participant) return null;
  for (const publication of participant.trackPublications.values()) {
    if (publication.kind !== 'video' || !publication.track || publication.isMuted) continue;
    let ref = refs.get(publication);
    if (!ref || ref.participant !== participant) refs.set(publication, (ref = { participant, publication }));
    return ref;
  }
  return null;
}

const EVENTS = ['trackSubscribed', 'trackUnsubscribed', 'trackMuted', 'trackUnmuted', 'localTrackPublished', 'localTrackUnpublished', 'participantConnected', 'participantDisconnected'] as const;

/**
 * The live camera track of this user or the other person, or null (camera off, or a session without video).
 *
 * The room is read as an external store. Looking into it during render is not enough: it changes
 * without React knowing, and the React Compiler keeps the first answer for the same room, so a
 * camera that came on after the video screen opened was never shown.
 */
export function useVideoRef(session: VoiceSession | null, who: 'local' | 'remote'): VideoRef | null {
  const room = roomOf(session);
  return useSyncExternalStore(
    (changed) => {
      if (!room) return () => {};
      const emitter = room as unknown as { on: (e: string, h: () => void) => void; off: (e: string, h: () => void) => void };
      EVENTS.forEach((e) => emitter.on(e, changed));
      return () => EVENTS.forEach((e) => emitter.off(e, changed));
    },
    () => (room ? find(room, who) : null),
  );
}

/** true while that side's camera picture is live, however the session draws it. */
export function useHasVideo(session: VoiceSession | null, who: 'local' | 'remote'): boolean {
  const ref = useVideoRef(session, who);
  // A session that draws video itself (the WebView in Expo Go) reports it; there is no room to look into.
  const own = useSyncExternalStore(
    (changed) => (session?.videoState ? session.on('video', changed) : () => {}),
    () => session?.videoState?.()[who] ?? false,
  );
  return session?.videoState ? own : !!ref;
}

/** Switch between the front and back camera. Best effort: not every device has two. */
export async function flipCamera(session: VoiceSession | null, facing: 'user' | 'environment'): Promise<boolean> {
  if (session?.flipCamera) return session.flipCamera(facing).then(() => true, () => false);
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
