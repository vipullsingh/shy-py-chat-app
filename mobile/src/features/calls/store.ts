// Live-call state that the shared `useCall` store has no fields for (video, games, in-call chat,
// connection quality, ringing, how the call ended). Client state only: the Call objects themselves
// also sit in the react-query cache under callKeys.call(id).
import { create } from 'zustand';

import type { Call, CallJoin, GameState } from '@/api/calls';

export type VideoState = 'off' | 'preview' | 'asking' | 'incoming' | 'on';
export type ChatLine = { id: number; fromMe: boolean; text: string; kind: 'text' | 'gift'; failed?: boolean; /** Received gift with a note: its id, so the note can be reported. */ giftNoteId?: string };
/** Who or what ended the call. */
export type EndedBy = 'me' | 'peer' | 'moderation' | 'dropped' | 'blocked';

export type CallUIState = {
  phase: 'idle' | 'connecting' | 'active';
  /** Media details for the call being joined. The token lasts one call. */
  join: CallJoin | null;
  call: Call | null;
  /** This user started a direct ring and waits for the other side to pick up. */
  ringingOut: boolean;
  /** An incoming ring (Faves, Wake me up). */
  ringing: Call | null;
  /** The other person left while connecting. */
  peerLeft: boolean;
  reconnecting: boolean;
  /** Epoch ms when a reconnect gives up. */
  reconnectUntil: number | null;
  weak: 'me' | 'peer' | null;
  /** This person took an ordinary phone call: the microphone is off until it ends. */
  held: boolean;
  /** The other person took an ordinary phone call. */
  peerHeld: boolean;
  peerSpeaking: boolean;
  video: VideoState;
  cameraOn: boolean;
  game: GameState | null;
  chat: ChatLine[];
  unread: number;
  chatOpen: boolean;
  ended: { call: Call; by: EndedBy } | null;
  /** The call screen is on screen and handles the end-of-call navigation itself. */
  screenMounted: boolean;
};

type Live = Pick<CallUIState, 'ringingOut' | 'peerLeft' | 'reconnecting' | 'reconnectUntil' | 'weak' | 'held' | 'peerHeld' | 'peerSpeaking' | 'video' | 'cameraOn' | 'game' | 'chat' | 'unread' | 'chatOpen'>;

export const LIVE_RESET: Live = {
  ringingOut: false,
  peerLeft: false,
  reconnecting: false,
  reconnectUntil: null,
  weak: null,
  held: false,
  peerHeld: false,
  peerSpeaking: false,
  video: 'off',
  cameraOn: false,
  game: null,
  chat: [],
  unread: 0,
  chatOpen: false,
};

export const useCallUI = create<CallUIState>(() => ({
  phase: 'idle',
  join: null,
  call: null,
  ringing: null,
  ended: null,
  screenMounted: false,
  ...LIVE_RESET,
}));
