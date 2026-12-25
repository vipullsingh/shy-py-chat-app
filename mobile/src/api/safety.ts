// Safety endpoints (R1–R3). Contract: docs/api.md "Safety".
import { api } from './client';
import type { Restriction } from './models';

export type ReportTargetType = 'profile' | 'photo' | 'topic' | 'comment' | 'message' | 'call' | 'club' | 'room' | 'gift_note' | 'club_message';
export type ReportInput = { target: { type: ReportTargetType; id: string }; reason: string; details?: string; alsoBlock?: boolean };
export type ReportResult = { id: string; supportServices?: { name: string; phone: string }[] };

export const safetyApi = {
  report: (input: ReportInput) => api.post<ReportResult>('/reports', input),
  block: (userId: string, alsoReport?: boolean) => api.put<void>(`/blocks/${userId}`, alsoReport ? { alsoReport: true } : {}),
  unblock: (userId: string) => api.delete<void>(`/blocks/${userId}`),
  restriction: () => api.get<Restriction | null>('/restriction'),
  appeal: (id: string, text: string) => api.post<Restriction | void>(`/restriction/${id}/appeal`, { text }),
};
