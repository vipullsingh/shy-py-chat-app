// A live room the person stepped out of without leaving (K4 "minimised room"). The audio session
// stays connected here, outside the screen, and the MiniRoomBar shows it. Going back to the room
// screen releases it and joins again with a fresh token.
import { create } from 'zustand';

import type { Room } from '@/api/models';
import { roomsApi } from '@/api/rooms';
import type { VoiceSession } from '@/voice';

export type HeldRoom = { roomId: string; clubId: string; title: string; clubName: string; muted: boolean; canSpeak: boolean; closesAt: string | null; closeReason: Room['closeReason'] };

let session: VoiceSession | null = null;

export const useHeldRoom = create<{ held: HeldRoom | null }>(() => ({ held: null }));

async function closeAudio() {
  const old = session;
  session = null;
  try {
    await old?.disconnect();
  } catch {
    // Already closed.
  }
}

/** Keep listening to a room after its screen closed. */
export function holdRoom(room: HeldRoom, voice: VoiceSession) {
  void closeAudio(); // only one room at a time
  session = voice;
  useHeldRoom.setState({ held: room });
}

/** Stop holding without telling the server: the room ended, or its screen is taking over again. */
export async function releaseHeldRoom() {
  useHeldRoom.setState({ held: null });
  await closeAudio();
}

/** The server sent the held room again: keep when it will close by itself. */
export function noteHeldRoom(room: Room) {
  const held = useHeldRoom.getState().held;
  if (!held || held.roomId !== room.id) return;
  useHeldRoom.setState({ held: { ...held, closesAt: room.closesAt ?? null, closeReason: room.closeReason ?? null } });
}

/** Leave the held room for real. */
export async function leaveHeldRoom() {
  const held = useHeldRoom.getState().held;
  await releaseHeldRoom();
  if (held) await roomsApi.leave(held.roomId).catch(() => {});
}

/** Mute or unmute myself from the bar. The server is told first; it refuses when a moderator muted me. */
export async function toggleHeldMute(): Promise<void> {
  const held = useHeldRoom.getState().held;
  if (!held || !held.canSpeak) return;
  const muted = !held.muted;
  await roomsApi.action(held.roomId, muted ? 'mute' : 'unmute');
  if (useHeldRoom.getState().held?.roomId !== held.roomId) return;
  await session?.setMuted(muted).catch(() => {});
  useHeldRoom.setState({ held: { ...held, muted } });
}
