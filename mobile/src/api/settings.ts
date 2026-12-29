// Settings endpoints (P6–P9). Contract: docs/api.md "Me, profiles, faves, visitors, settings".
import { api, type Page } from './client';
import type { UserBrief } from './models';

export type PrivacySettings = {
  whoCanTalk: 'everyone' | 'faves' | 'none';
  whoCanMessage: 'everyone' | 'called' | 'none';
  whoCanRing: 'faves' | 'none';
  topicStates: { mode: 'all' | 'include' | 'exclude'; states: string[] };
  showOnline: boolean;
  showAge: boolean;
  showGender: boolean;
  showCallCount: boolean;
  readReceipts: boolean;
  appearInSearch: boolean;
  privateBrowsing: boolean;
};

export type NotificationSettings = {
  talkRequests: boolean;
  messages: boolean;
  messageRequests: boolean;
  comments: boolean;
  favesTopic: boolean;
  favesAvailable: boolean;
  clubRooms: boolean;
  clubMentions: boolean;
  gifts: boolean;
  offers: boolean;
  quietHours: { enabled: boolean; start: string; end: string; tz: string };
};

export type AppSettings = { language: 'en' | 'hi'; theme: 'system' | 'light' | 'dark'; noiseSuppression: boolean; useLessData: boolean };

export type SignInMethod = { kind: 'phone' | 'email' | 'google' | 'apple'; label: string; verified: boolean };
export type AccountDevice = { id: string; model: string; platform: string; lastSeenAt: string; current: boolean };
export type Account = { methods: SignInMethod[]; devices: AccountDevice[]; deletion: { scheduledFor: string } | null };

export type Consent = { key: string; title: string; description: string; granted: boolean; at: string | null };
export type BlockRow = { user: UserBrief; since: string };
/** One of my complaints to the Grievance Officer or support requests, with the reply once there is one. */
export type MyTicket = { ticket: string; kind: 'grievance' | 'contact'; subject: string; text: string; status: 'open' | 'closed'; createdAt: string; dueAt: string | null; reply: string | null; repliedAt: string | null };

export const settingsApi = {
  privacy: () => api.get<PrivacySettings>('/settings/privacy'),
  patchPrivacy: (patch: Partial<PrivacySettings>) => api.patch<PrivacySettings>('/settings/privacy', patch),
  notifications: () => api.get<NotificationSettings>('/settings/notifications'),
  patchNotifications: (patch: Partial<NotificationSettings>) => api.patch<NotificationSettings>('/settings/notifications', patch),
  app: () => api.get<AppSettings>('/settings/app'),
  patchApp: (patch: Partial<AppSettings>) => api.patch<AppSettings>('/settings/app', patch),

  account: () => api.get<Account>('/account'),
  linkMethod: (requestId: string, code: string) => api.post<Account>('/account/methods', { requestId, code }),
  unlinkMethod: (kind: SignInMethod['kind']) => api.delete<Account>(`/account/methods/${kind}`),
  logoutDevice: (id: string) => api.delete<void>(`/account/devices/${id}`),
  exportData: () => api.post<{ status: 'queued' | 'ready'; ticket: string; downloadUrl?: string; expiresAt?: string }>('/account/export'),
  takeBreak: () => api.post<void>('/account/break'),
  deleteAccount: (reason?: string) => api.post<{ scheduledFor: string }>('/account/delete', reason ? { reason } : {}),
  cancelDeletion: () => api.post<void>('/account/delete/cancel'),

  consents: () => api.get<Consent[]>('/consents'),
  setConsent: (key: string, granted: boolean) => api.put<void>(`/consents/${key}`, { granted }),

  grievance: (subject: string, text: string) => api.post<{ ticket: string }>('/grievances', { subject, text }),
  contact: (subject: string, text: string, email?: string) => api.post<{ ticket: string }>('/support/contact', { subject, text, ...(email ? { email } : {}) }),

  blocks: (cursor?: string | null) => api.get<Page<BlockRow>>('/blocks', { cursor }),
  tickets: (cursor?: string | null) => api.get<Page<MyTicket>>('/tickets', { cursor }),
};
