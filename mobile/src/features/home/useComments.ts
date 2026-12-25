// H4 comments: paged from the API, kept live by the socket (`topic.subscribe`, comment.new / comment.removed).
import { useInfiniteQuery, type InfiniteData } from '@tanstack/react-query';
import { useEffect } from 'react';

import type { Page } from '@/api/client';
import type { Comment } from '@/api/models';
import { topicsApi } from '@/api/topics';
import { socket, useSocketEvent } from '@/realtime/socket';
import { queryClient } from '@/state/query';

import { patchTopic } from './cache';

type Pages = InfiniteData<Page<Comment>>;
const key = (topicId: string) => ['comments', topicId] as const;

function update(topicId: string, fn: (items: Comment[]) => Comment[]) {
  queryClient.setQueryData<Pages>(key(topicId), (data) => {
    if (!data) return data;
    // Treat all pages as one list, then put the result back on the first page boundary.
    const all = fn(data.pages.flatMap((p) => p.items));
    const pages = data.pages.map((p, i) => ({ ...p, items: i === 0 ? all : [] }));
    return { ...data, pages };
  });
}

const has = (items: Comment[], id: string) => items.some((c) => c.id === id || c.replies?.some((r) => r.id === id));

/** Insert a comment (or a reply under its parent) and bump the topic's count. Safe to call twice for the same comment. */
export function addComment(comment: Comment) {
  let added = false;
  update(comment.topicId, (items) => {
    if (has(items, comment.id)) return items;
    added = true;
    // Top-level comments are listed newest first, replies oldest first.
    if (!comment.parentId) return [{ ...comment, replies: comment.replies ?? [] }, ...items];
    return items.map((c) => (c.id === comment.parentId ? { ...c, replies: [...(c.replies ?? []), comment] } : c));
  });
  if (added) {
    const topic = queryClient.getQueryData<{ commentCount: number }>(['topic', comment.topicId]);
    if (topic) patchTopic(comment.topicId, { commentCount: topic.commentCount + 1 });
  }
  return added;
}

/** A removed parent keeps its replies under "Comment removed"; anything else disappears. */
export function removeComment(topicId: string, id: string) {
  const before = queryClient.getQueryData<Pages>(key(topicId));
  // Count it once: a parent that is already a "Comment removed" placeholder was counted before.
  if (before?.pages.flatMap((p) => p.items).some((c) => (c.id === id && c.text !== null) || c.replies?.some((r) => r.id === id))) {
    const topic = queryClient.getQueryData<{ commentCount: number }>(['topic', topicId]);
    if (topic) patchTopic(topicId, { commentCount: Math.max(0, topic.commentCount - 1) });
  }
  update(topicId, (items) =>
    items
      .filter((c) => c.id !== id || (c.replies?.length ?? 0) > 0)
      .map((c) => (c.id === id ? { ...c, text: null, author: null } : c.replies?.some((r) => r.id === id) ? { ...c, replies: c.replies.filter((r) => r.id !== id) } : c)),
  );
}

export function patchComment(topicId: string, id: string, patch: Partial<Comment>) {
  update(topicId, (items) => items.map((c) => (c.id === id ? { ...c, ...patch } : c.replies?.some((r) => r.id === id) ? { ...c, replies: c.replies.map((r) => (r.id === id ? { ...r, ...patch } : r)) } : c)));
}

export function useComments(topicId: string, enabled: boolean) {
  const query = useInfiniteQuery({
    queryKey: key(topicId),
    queryFn: ({ pageParam }) => topicsApi.comments(topicId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
  });

  // Live comments while the screen is open. Subscribe again whenever the socket reconnects.
  useEffect(() => {
    if (!enabled) return;
    socket.send('topic.subscribe', { topicId });
    const off = socket.onStatus((status) => {
      if (status === 'open') socket.send('topic.subscribe', { topicId });
    });
    return () => {
      off();
      socket.send('topic.unsubscribe', { topicId });
    };
  }, [topicId, enabled]);

  useSocketEvent<Comment>('comment.new', (comment) => {
    if (comment?.topicId !== topicId) return;
    addComment(comment);
  });
  useSocketEvent<{ id: string; topicId: string }>('comment.removed', (data) => {
    if (data?.topicId === topicId) removeComment(topicId, data.id);
  });

  const comments = (query.data?.pages ?? []).flatMap((p) => p.items);
  return { ...query, comments };
}
