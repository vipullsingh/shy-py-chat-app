// The current call, kept outside the call screen so the mini call bar can show on every screen
// and the voice session survives navigation.
import { create } from 'zustand';

import type { VoiceSession } from '@/voice';

export type CallPeer = { id: string; nickname: string; avatarUrl?: string | null; rating?: number | null };
export type CurrentCall = {
  callId: string;
  peer: CallPeer;
  /** Epoch milliseconds when the call connected. */
  startedAt: number;
  muted: boolean;
  speaker?: boolean;
  topicText?: string;
  /** The call screen is hidden and the mini bar shows. */
  minimised?: boolean;
};

type CallState = {
  current: CurrentCall | null;
  /** Live media session for the current call (not serialisable). */
  session: VoiceSession | null;
  start: (call: CurrentCall, session?: VoiceSession | null) => void;
  update: (patch: Partial<CurrentCall>) => void;
  setSession: (session: VoiceSession | null) => void;
  /** Clear the call and disconnect its session. */
  end: () => void;
};

export const useCall = create<CallState>((set, get) => ({
  current: null,
  session: null,
  start: (current, session = null) => set({ current, session }),
  update: (patch) => set((s) => (s.current ? { current: { ...s.current, ...patch } } : {})),
  setSession: (session) => set({ session }),
  end: () => {
    void get().session?.disconnect();
    set({ current: null, session: null });
  },
}));
