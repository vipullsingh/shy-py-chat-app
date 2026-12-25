// H1 feed: 20 topics a page, infinite scroll, pull to refresh.
import { useInfiniteQuery } from '@tanstack/react-query';

import { topicsApi, type FeedFilters, type FeedTab } from '@/api/topics';
import { useLimit } from '@/state/auth';

export function useFeed(tab: FeedTab, filters: FeedFilters) {
  const pageSize = useLimit('feedPage', 20);
  const query = useInfiniteQuery({
    queryKey: ['feed', tab, filters, pageSize],
    queryFn: ({ pageParam }) => topicsApi.feed(tab, filters, pageParam, pageSize),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  // A topic can show up on two pages when the ranking shifts between requests: keep the first.
  const seen = new Set<string>();
  const topics = (query.data?.pages ?? []).flatMap((p) => p.items).filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)));
  return { ...query, topics };
}
