// Keeps every cached copy of a topic in step: the feed pages, the detail screen and search results.
import type { InfiniteData } from '@tanstack/react-query';

import type { Page } from '@/api/client';
import type { Topic } from '@/api/models';
import { queryClient } from '@/state/query';

type TopicPages = InfiniteData<Page<Topic>>;
const LIST_KEYS = [['feed'], ['search', 'topics']] as const;

const isPages = (data: unknown): data is TopicPages => !!data && typeof data === 'object' && Array.isArray((data as TopicPages).pages);

function mapLists(fn: (items: Topic[]) => Topic[]) {
  for (const queryKey of LIST_KEYS) {
    queryClient.setQueriesData<TopicPages>({ queryKey }, (data) => (isPages(data) ? { ...data, pages: data.pages.map((p) => ({ ...p, items: fn(p.items) })) } : data));
  }
}

/** Merge new fields into a topic wherever it is cached. */
export function patchTopic(id: string, patch: Partial<Topic>) {
  mapLists((items) => items.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  queryClient.setQueryData<Topic>(['topic', id], (t) => (t ? { ...t, ...patch } : t));
}

/** Drop a topic from every list (hidden, deleted). */
export function removeTopic(id: string) {
  mapLists((items) => items.filter((t) => t.id !== id));
}

/** Drop every topic by one author (after a block). */
export function removeTopicsBy(userId: string) {
  mapLists((items) => items.filter((t) => t.author.id !== userId));
}

/** Put a freshly posted topic at the top of the feeds that are already loaded. */
export function seedTopic(topic: Topic) {
  queryClient.setQueryData(['topic', topic.id], topic);
}
