// Talk requests and calls (C1–C8). Contract: docs/api.md "Talk requests and calls" and "Realtime".
import { api, type Page } from './client';
import type { Call, CallJoin, Conversation, TalkRequest, UserBrief, UserProfile } from './models';

export type { Call, CallJoin, TalkRequest };

export type TalkSource = TalkRequest['source'];
export type GameKey = 'questions' | 'truths' | 'rather' | 'guess';
export type GameState = {
  game: GameKey;
  status: 'invited' | 'active';
  invitedBy: string;
  card: { index: number; text: string; textHi?: string; options?: string[]; optionsHi?: string[] } | null;
  turnUserId: string | null;
};
export type GameAction = 'invite' | 'accept' | 'decline' | 'next' | 'skip' | 'end';
export type VideoAction = 'request' | 'accept' | 'decline' | 'off';
export type EndReason = 'hangup' | 'failed' | 'report';

// Realtime payloads.
export type CallRingingEvent = { call: Call };
/** The other person took an ordinary phone call (held: true) or came back (false). */
export type CallHoldEvent = { callId: string; fromUserId: string; held: boolean };
export type CallVideoEvent = { callId: string; action: VideoAction; fromUserId: string };
export type CallGameEvent = { callId: string; game: GameState | null };
export type CallChatEvent = { callId: string; fromUserId: string; text: string; at: string };
export type CallGiftEvent = { id?: string; giftId: string; from: UserBrief; toUserId: string; note?: string | null };

/** The parts of GET /meta the call screens use. */
export type CallsMeta = {
  complimentTags?: { key: string; name: string }[];
  languages?: { code: string; name: string; nativeName: string }[];
};

export const callsApi = {
  sendRequest: (body: { toUserId: string; topicId?: string; note?: string; source: TalkSource }) => api.post<TalkRequest>('/talk-requests', body),
  listRequests: (box: 'incoming' | 'outgoing') => api.get<Page<TalkRequest> | TalkRequest[]>('/talk-requests', { box, limit: 50 }).then((r) => (Array.isArray(r) ? r : (r?.items ?? []))),
  acceptRequest: (id: string) => api.post<CallJoin>(`/talk-requests/${id}/accept`),
  skipRequest: (id: string) => api.post<void>(`/talk-requests/${id}/skip`),
  cancelRequest: (id: string) => api.post<void>(`/talk-requests/${id}/cancel`),

  ring: (userId: string, type?: 'voice' | 'video') => api.post<CallJoin>('/calls/ring', { userId, type }),
  get: (id: string) => api.get<Call>(`/calls/${id}`),
  join: (id: string) => api.post<CallJoin>(`/calls/${id}/join`),
  connected: (id: string) => api.post<Call>(`/calls/${id}/connected`),
  end: (id: string, reason: EndReason = 'hangup') => api.post<Call>(`/calls/${id}/end`, { reason }),
  hold: (id: string, held: boolean) => api.post<void>(`/calls/${id}/hold`, { held }),
  video: (id: string, action: VideoAction) => api.post<void>(`/calls/${id}/video`, { action }),
  game: (id: string, action: GameAction, game?: GameKey) => api.post<{ game: GameState | null }>(`/calls/${id}/game`, { action, game }),
  chat: (id: string, text: string) => api.post<void>(`/calls/${id}/chat`, { text }),
  rate: (id: string, stars: number, tags: string[]) => api.post<void>(`/calls/${id}/rate`, { stars, tags }),
  history: (cursor?: string | null) => api.get<Page<Call>>('/calls', { cursor, limit: 30 }),
  remove: (id: string) => api.delete<void>(`/calls/${id}`),

  // Endpoints owned by other areas that the call screens need.
  addFave: (userId: string) => api.put<void>(`/faves/${userId}`),
  removeFave: (userId: string) => api.delete<void>(`/faves/${userId}`),
  messageRequest: (userId: string, text: string) => api.post<Conversation>('/conversations', { userId, text }),
  profile: (userId: string) => api.get<UserProfile>(`/users/${userId}`),
  meta: () => api.get<CallsMeta>('/meta', undefined, { anonymous: true }),
};

export const callKeys = {
  call: (id: string) => ['calls', 'detail', id] as const,
  history: ['calls', 'history'] as const,
  meta: ['meta'] as const,
};
