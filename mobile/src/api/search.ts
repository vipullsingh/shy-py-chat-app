// H6 Search. Contract: docs/api.md "Topics, feed, search, carousel".
import { api, type Page } from './client';
import type { ClubBrief, Topic, UserBrief } from './models';

export type SearchType = 'topics' | 'people' | 'clubs';
export type SearchResult = { topics: Topic; people: UserBrief; clubs: ClubBrief };

export const searchApi = {
  search: <T extends SearchType>(q: string, type: T, cursor?: string | null, signal?: AbortSignal) => api.get<Page<SearchResult[T]>>('/search', { q, type, cursor, limit: 20 }, { signal }),
  suggest: () => api.get<{ recent: string[]; trending: string[] }>('/search/suggest'),
};
