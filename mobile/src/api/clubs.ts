// Clubs endpoints (K1–K3, K5, K6). Contract: docs/api.md "Clubs and rooms".
import { api, type Page } from './client';
import type { Club, ClubBrief, ClubMessage, Member, Room, Topic, UserBrief } from './models';
import type { RoomMedia } from './rooms';

export type ClubSection = 'live' | 'mine' | 'discover' | 'suggested';
export type ClubAccess = ClubBrief['access'];
export type RoomStarters = Club['roomStarters'];
export type ClubRole = Member['role'];
export type MuteFor = '1h' | '1d' | '7d';

export type ClubInput = { name: string; description: string; coverUploadId?: string; language: string; category: string; access: ClubAccess; roomStarters: RoomStarters; rules: string[] };
/** Leader edits. The contract only says "leader edits": these are the Club fields a leader owns. */
export type ClubPatch = Partial<ClubInput & { slowModeSec: number; roomsPaused: boolean }>;

export type ClubMessageInput = { kind: 'text' | 'photo' | 'voice' | 'sticker'; text?: string; uploadId?: string; replyTo?: string; stickerId?: string };
export type JoinRequest = { user: UserBrief; at: string };
export type ClubBan = { user: UserBrief; reason?: string | null; at?: string };
export type ClubReport = { id: string; target: { type: string; id: string; preview: string | null }; reason: string; count: number; lastAt: string };
export type ReportAction = 'dismiss' | 'delete' | 'mute_1h' | 'mute_1d' | 'mute_7d' | 'ban';

export const clubsApi = {
  list: (params: { section: ClubSection; category?: string; q?: string; cursor?: string | null }) => api.get<Page<ClubBrief>>('/clubs', params),
  create: (input: ClubInput) => api.post<Club>('/clubs', input),
  get: (id: string) => api.get<Club>(`/clubs/${id}`),
  update: (id: string, patch: ClubPatch) => api.patch<Club>(`/clubs/${id}`, patch),
  remove: (id: string, confirmName: string) => api.delete<void>(`/clubs/${id}`, { body: { confirmName } }),
  join: (id: string) => api.post<ClubBrief>(`/clubs/${id}/join`),
  leave: (id: string) => api.post<ClubBrief>(`/clubs/${id}/leave`),
  mute: (id: string, muted: boolean) => api.post<ClubBrief>(`/clubs/${id}/mute`, { muted }),

  messages: (id: string, cursor?: string | null) => api.get<Page<ClubMessage>>(`/clubs/${id}/messages`, { cursor }),
  sendMessage: (id: string, input: ClubMessageInput) => api.post<ClubMessage>(`/clubs/${id}/messages`, input),
  deleteMessage: (id: string, messageId: string) => api.delete<void>(`/clubs/${id}/messages/${messageId}`),
  react: (id: string, messageId: string, emoji: string | null) => api.put<ClubMessage | void>(`/clubs/${id}/messages/${messageId}/reaction`, { emoji }),
  topics: (id: string, cursor?: string | null) => api.get<Page<Topic>>(`/clubs/${id}/topics`, { cursor }),

  members: (id: string, params: { role?: ClubRole | ''; q?: string; cursor?: string | null } = {}) => api.get<Page<Member>>(`/clubs/${id}/members`, params),
  joinRequests: (id: string) => api.get<Page<JoinRequest>>(`/clubs/${id}/join-requests`),
  decideJoinRequest: (id: string, userId: string, approve: boolean) => api.post<void>(`/clubs/${id}/join-requests/${userId}`, { approve }),
  updateMember: (id: string, userId: string, patch: { role?: 'admin' | 'member'; muteFor?: MuteFor | null }) => api.patch<Member | void>(`/clubs/${id}/members/${userId}`, patch),
  ban: (id: string, userId: string, reason: string) => api.delete<void>(`/clubs/${id}/members/${userId}`, { body: { reason } }),
  bans: (id: string) => api.get<Page<ClubBan>>(`/clubs/${id}/bans`),
  unban: (id: string, userId: string) => api.delete<void>(`/clubs/${id}/bans/${userId}`),
  answerLeadershipOffer: (id: string, accept: boolean) => api.post<Club>(`/clubs/${id}/leadership-offer`, { accept }),
  transfer: (id: string, toUserId: string) => api.post<void>(`/clubs/${id}/transfer`, { toUserId }),
  invite: (id: string, userIds: string[]) => api.post<void>(`/clubs/${id}/invite`, { userIds }),

  reports: (id: string) => api.get<Page<ClubReport>>(`/clubs/${id}/reports`),
  actOnReport: (id: string, reportId: string, action: ReportAction) => api.post<void>(`/clubs/${id}/reports/${reportId}`, { action }),

  startRoom: (id: string, title: string) => api.post<{ room: Room; media: RoomMedia }>(`/clubs/${id}/rooms`, { title }),
  /** GET /faves?tab=mine, for the "Invite your Faves" prompt. */
  faves: () => api.get<Page<{ user: UserBrief; since: string }>>('/faves', { tab: 'mine', limit: 50 }),
};
