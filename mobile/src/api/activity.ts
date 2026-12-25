// Activity endpoints (M3). Contract: docs/api.md "Chats and activity".
import { api, type Page } from './client';
import type { Activity } from './models';

export type ActivityKind = Activity['kind'];

export const activityApi = {
  /** `kind` may list several kinds separated by commas. */
  list: (params: { kind?: string; cursor?: string | null } = {}) => api.get<Page<Activity>>('/activity', params),
  /** Mark as read. All items when `ids` is omitted (sticky moderation notices stay until opened). */
  read: (ids?: string[]) => api.post<void>('/activity/read', ids ? { ids } : {}),
};
