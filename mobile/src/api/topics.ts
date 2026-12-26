// Topics, feed and comments (H1-H5). Contract: docs/api.md "Topics, feed, search, carousel".
import { api, type Page } from './client';
import type { ClubBrief, Comment, Topic } from './models';

export type FeedTab = 'foryou' | 'new' | 'faves';
export type FeedFilters = { language?: string | null; category?: string | null; state?: string | null; availableNow?: boolean; ageMin?: number | null; ageMax?: number | null };
export type NewTopicInput = { text: string; language: string; category: string; audience: Topic['audience']; clubId?: string; callsAllowed: boolean; wakeAt?: string };
export type LikeResult = { likeCount: number; likedByMe: boolean };

const feedQuery = (tab: FeedTab, f: FeedFilters) => ({
  tab,
  language: f.language,
  category: f.category,
  state: f.state,
  availableNow: f.availableNow ? true : undefined,
  ageMin: f.ageMin,
  ageMax: f.ageMax,
});

export const topicsApi = {
  feed: (tab: FeedTab, filters: FeedFilters, cursor?: string | null, limit = 20) => api.get<Page<Topic>>('/feed', { ...feedQuery(tab, filters), cursor, limit }),
  /** H2: how many topics the filters would show. */
  feedCount: (tab: FeedTab, filters: FeedFilters) => api.get<{ count: number }>('/feed', { ...feedQuery(tab, filters), countOnly: 1 }),
  /** H1: topics posted since an RFC 3339 time. */
  newCount: (since: string, tab: FeedTab, filters: FeedFilters) => api.get<{ count: number }>('/feed/new-count', { ...feedQuery(tab, filters), since }),

  /** My own topics, newest first (includes closed ones). */
  /** H3: today's free topics, counted by the server. */
  quota: () => api.get<{ used: number; limit: number | null; remaining: number | null; resetsAt: string }>('/topics/quota'),
  mine: (cursor?: string | null) => api.get<Page<Topic>>('/me/topics', { cursor, limit: 50 }),
  create: (input: NewTopicInput) => api.post<Topic>('/topics', input),
  get: (id: string) => api.get<Topic>(`/topics/${id}`),
  update: (id: string, patch: { callsAllowed?: boolean; commentsAllowed?: boolean; status?: 'closed' }) => api.patch<Topic>(`/topics/${id}`, patch),
  remove: (id: string) => api.delete<void>(`/topics/${id}`),
  like: (id: string, on: boolean) => (on ? api.put<LikeResult>(`/topics/${id}/like`) : api.delete<LikeResult>(`/topics/${id}/like`)),
  hide: (id: string) => api.post<void>(`/topics/${id}/hide`),

  comments: (id: string, cursor?: string | null) => api.get<Page<Comment>>(`/topics/${id}/comments`, { cursor, limit: 50 }),
  addComment: (id: string, text: string, parentId?: string | null) => api.post<Comment>(`/topics/${id}/comments`, { text, parentId: parentId ?? undefined }),
  removeComment: (commentId: string) => api.delete<void>(`/comments/${commentId}`),
  likeComment: (commentId: string, on: boolean) => (on ? api.put<LikeResult>(`/comments/${commentId}/like`) : api.delete<LikeResult>(`/comments/${commentId}/like`)),

  /** H5. Money moves: the same Idempotency-Key always returns the first result. */
  promote: (id: string, input: { hours: number; design: string }, idempotencyKey: string) =>
    api.post<{ topic: Topic; balance: number }>(`/topics/${id}/promote`, input, { headers: { 'Idempotency-Key': idempotencyKey } }),

  /** H3 audience: clubs the user belongs to. */
  myClubs: () => api.get<Page<ClubBrief>>('/clubs', { section: 'mine', limit: 50 }),
};
