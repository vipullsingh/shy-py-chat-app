// Query keys, hooks and cache updates for private chats and activity (M1–M3).
import { useInfiniteQuery, useQuery, type InfiniteData } from '@tanstack/react-query';
import { create } from 'zustand';

import { activityApi } from '@/api/activity';
import { chatsApi, type ConversationTab } from '@/api/chats';
import type { Page } from '@/api/client';
import type { Activity, Conversation, Message } from '@/api/models';
import { useSocketEvent } from '@/realtime/socket';
import { useBadges } from '@/state/badges';
import { queryClient } from '@/state/query';

export type Inf<T> = InfiniteData<Page<T>, string | null>;

export const chatKeys = {
  lists: ['conversations'] as const,
  list: (tab: ConversationTab, q: string) => ['conversations', tab, q] as const,
  one: (id: string) => ['conversation', id] as const,
  messages: (id: string) => ['messages', id] as const,
  activityAll: ['activity'] as const,
  activity: (kind: string) => ['activity', kind] as const,
};

export const flat = <T,>(data: Inf<T> | undefined): T[] => data?.pages.flatMap((p) => p.items ?? []) ?? [];

/** Apply `fn` to every page's items. */
export function mapPages<T>(data: Inf<T> | undefined, fn: (items: T[], pageIndex: number) => T[]): Inf<T> | undefined {
  if (!data) return data;
  return { ...data, pages: data.pages.map((p, i) => ({ ...p, items: fn(p.items ?? [], i) })) };
}

export function useConversations(tab: ConversationTab, q: string) {
  return useInfiniteQuery({
    queryKey: chatKeys.list(tab, q),
    queryFn: ({ pageParam }) => chatsApi.list({ tab, q: q || undefined, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** Pinned chats first, then the most recent. */
export const sortConversations = (list: Conversation[]): Conversation[] => [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned) || (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));

function cachedConversation(id: string): Conversation | undefined {
  for (const [, data] of queryClient.getQueriesData<Inf<Conversation>>({ queryKey: chatKeys.lists })) {
    const found = flat(data).find((c) => c.id === id);
    if (found) return found;
  }
  return undefined;
}

/**
 * One conversation. The contract has no GET /conversations/{id}, so this reads the list cache
 * and otherwise looks through both tabs.
 */
export function useConversation(id: string) {
  return useQuery({
    queryKey: chatKeys.one(id),
    queryFn: async (): Promise<Conversation | null> => {
      const cached = cachedConversation(id);
      if (cached) return cached;
      for (const tab of ['chats', 'requests'] as const) {
        let cursor: string | null = null;
        for (let page = 0; page < 5; page++) {
          const res: Page<Conversation> = await chatsApi.list({ tab, cursor });
          const found = res.items.find((c) => c.id === id);
          if (found) return found;
          cursor = res.nextCursor;
          if (!cursor) break;
        }
      }
      return null;
    },
    initialData: () => cachedConversation(id),
    staleTime: 15_000,
    enabled: !!id,
  });
}

/** Put a changed conversation into every cached list it belongs to. */
export function upsertConversation(conv: Conversation): void {
  queryClient.setQueryData(chatKeys.one(conv.id), conv);
  for (const [key, data] of queryClient.getQueriesData<Inf<Conversation>>({ queryKey: chatKeys.lists })) {
    const [, tab, q] = key as readonly [string, ConversationTab, string];
    if (q) {
      void queryClient.invalidateQueries({ queryKey: key });
      continue;
    }
    if (!data) continue;
    const belongs = tab === 'requests' ? conv.status === 'request' : conv.status !== 'request';
    const exists = flat(data).some((c) => c.id === conv.id);
    queryClient.setQueryData<Inf<Conversation>>(
      key,
      mapPages(data, (items, i) => {
        if (!belongs) return items.filter((c) => c.id !== conv.id);
        if (exists) return items.map((c) => (c.id === conv.id ? conv : c));
        return i === 0 ? [conv, ...items] : items;
      }),
    );
  }
}

export function patchConversation(id: string, patch: Partial<Conversation>): void {
  const cur = queryClient.getQueryData<Conversation | null>(chatKeys.one(id)) ?? cachedConversation(id);
  if (cur) upsertConversation({ ...cur, ...patch });
}

export function removeConversation(id: string): void {
  queryClient.removeQueries({ queryKey: chatKeys.one(id) });
  queryClient.setQueriesData<Inf<Conversation>>({ queryKey: chatKeys.lists }, (data) => mapPages(data, (items) => items.filter((c) => c.id !== id)));
}

/** Chats tab badge = unread chats + waiting requests (PRD section 2). */
export function syncChatsBadge(): void {
  const chats = flat(queryClient.getQueryData<Inf<Conversation>>(chatKeys.list('chats', '')));
  const requests = flat(queryClient.getQueryData<Inf<Conversation>>(chatKeys.list('requests', '')));
  if (!queryClient.getQueryData(chatKeys.list('chats', ''))) return;
  const n = chats.filter((c) => c.unread > 0 && !c.muted).length + requests.filter((c) => !c.requestFromMe).length;
  useBadges.getState().set('chats', n > 0 ? n : null);
}

// ── Messages ────────────────────────────────────────────────────────────────

export function useMessages(conversationId: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: chatKeys.messages(conversationId),
    queryFn: ({ pageParam }) => chatsApi.messages(conversationId, pageParam),
    initialPageParam: null as string | null,
    // Older pages are asked for with ?before=<oldest loaded message id>.
    getNextPageParam: (last) => (last.items.length > 0 && last.nextCursor !== null ? last.items[last.items.length - 1].id : undefined),
    enabled: enabled && !!conversationId,
  });
}

/** Add a new message (newest first) or replace it when it is already there. */
export function upsertMessage(msg: Message): void {
  queryClient.setQueryData<Inf<Message>>(chatKeys.messages(msg.conversationId), (data) => {
    if (!data) return data;
    const exists = flat(data).some((m) => m.id === msg.id);
    return mapPages(data, (items, i) => (exists ? items.map((m) => (m.id === msg.id ? { ...m, ...msg } : m)) : i === 0 ? [msg, ...items] : items));
  });
}

export function patchMessage(conversationId: string, id: string, patch: Partial<Message> | ((m: Message) => Message)): void {
  queryClient.setQueryData<Inf<Message>>(chatKeys.messages(conversationId), (data) => mapPages(data, (items) => items.map((m) => (m.id === id ? (typeof patch === 'function' ? patch(m) : { ...m, ...patch }) : m))));
}

export function removeMessage(conversationId: string, id: string): void {
  queryClient.setQueryData<Inf<Message>>(chatKeys.messages(conversationId), (data) => mapPages(data, (items) => items.filter((m) => m.id !== id)));
}

// ── Typing (client state only) ──────────────────────────────────────────────

type TypingState = { until: Record<string, number>; mark: (conversationId: string) => void; clear: (conversationId: string) => void };
const TYPING_MS = 4000;
export const useTyping = create<TypingState>((set, get) => ({
  until: {},
  mark: (id) => {
    const until = Date.now() + TYPING_MS;
    set((s) => ({ until: { ...s.until, [id]: until } }));
    setTimeout(() => {
      if (get().until[id] === until) get().clear(id);
    }, TYPING_MS + 50);
  },
  clear: (id) =>
    set((s) => {
      const { [id]: _gone, ...rest } = s.until;
      return { until: rest };
    }),
}));
export const useIsTyping = (conversationId: string): boolean => useTyping((s) => !!s.until[conversationId]);

// ── Activity ────────────────────────────────────────────────────────────────

export function useActivity(kind: string) {
  return useInfiniteQuery({
    queryKey: chatKeys.activity(kind),
    queryFn: ({ pageParam }) => activityApi.list({ kind: kind || undefined, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function prependActivity(item: Activity): void {
  for (const [key, data] of queryClient.getQueriesData<Inf<Activity>>({ queryKey: chatKeys.activityAll })) {
    const kind = String(key[1] ?? '');
    if (!data || (kind && !kind.split(',').includes(item.kind))) continue;
    if (flat(data).some((a) => a.id === item.id)) continue;
    queryClient.setQueryData<Inf<Activity>>(key, mapPages(data, (items, i) => (i === 0 ? [item, ...items] : items)));
  }
}

export function markActivityRead(ids: string[] | 'all'): void {
  queryClient.setQueriesData<Inf<Activity>>({ queryKey: chatKeys.activityAll }, (data) =>
    mapPages(data, (items) => items.map((a) => (ids === 'all' ? (a.sticky && a.kind === 'moderation' ? a : { ...a, read: true }) : ids.includes(a.id) ? { ...a, read: true } : a))),
  );
}

/** true when the Activity bell should show its dot. */
export function useActivityUnread(): boolean {
  const q = useActivity('');
  return flat(q.data).some((a) => !a.read);
}

/** Keep the activity cache live. Mounted by the chat list (for the bell) and the Activity screen. */
export function useActivityRealtime(): void {
  useSocketEvent<Activity>('activity.new', (a) => {
    if (a?.id) prependActivity(a);
  });
}
