// Talk requests: the ones this user is waiting on (C1 waiting bar) and the ones waiting for
// this user (C2 tray). The calls feature keeps these in sync from the API and socket events.
import { create } from 'zustand';

export type RequestStatus = 'waiting' | 'accepted' | 'declined' | 'cancelled' | 'expired';
export type RequestPerson = { id: string; nickname: string; avatarUrl?: string | null; rating?: number | null; state?: string | null; languages?: { code: string; level: string }[]; isFave?: boolean };
export type TalkRequest = {
  id: string;
  /** The other person: the receiver for outgoing requests, the sender for incoming ones. */
  person: RequestPerson;
  topicId?: string | null;
  topicText?: string | null;
  note?: string | null;
  status: RequestStatus;
  /** ISO time when the request stops being valid (2 minutes after sending). */
  expiresAt: string;
  createdAt?: string;
};

type RequestsState = {
  outgoing: TalkRequest[];
  incoming: TalkRequest[];
  setOutgoing: (list: TalkRequest[]) => void;
  setIncoming: (list: TalkRequest[]) => void;
  upsertOutgoing: (request: TalkRequest) => void;
  upsertIncoming: (request: TalkRequest) => void;
  removeOutgoing: (id: string) => void;
  removeIncoming: (id: string) => void;
  clear: () => void;
};

// Faves are pinned first, then newest first (PRD C2).
const sortIncoming = (list: TalkRequest[]) => [...list].sort((a, b) => Number(!!b.person.isFave) - Number(!!a.person.isFave) || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
const upsert = (list: TalkRequest[], r: TalkRequest) => (list.some((x) => x.id === r.id) ? list.map((x) => (x.id === r.id ? { ...x, ...r } : x)) : [r, ...list]);

export const useRequests = create<RequestsState>((set) => ({
  outgoing: [],
  incoming: [],
  setOutgoing: (outgoing) => set({ outgoing }),
  setIncoming: (incoming) => set({ incoming: sortIncoming(incoming) }),
  upsertOutgoing: (r) => set((s) => ({ outgoing: upsert(s.outgoing, r) })),
  upsertIncoming: (r) => set((s) => ({ incoming: sortIncoming(upsert(s.incoming, r)) })),
  removeOutgoing: (id) => set((s) => ({ outgoing: s.outgoing.filter((r) => r.id !== id) })),
  removeIncoming: (id) => set((s) => ({ incoming: s.incoming.filter((r) => r.id !== id) })),
  clear: () => set({ outgoing: [], incoming: [] }),
}));
