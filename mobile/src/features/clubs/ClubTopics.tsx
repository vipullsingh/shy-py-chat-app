// The Topics tab of a club (K2).
import { useInfiniteQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FlatList, RefreshControl } from 'react-native';

import { clubsApi } from '@/api/clubs';
import { flat } from '@/features/chats/data';
import { errorCode } from '@/features/chats/errors';
import { useSlow } from '@/features/chats/format';
import { TopicCard } from '@/features/home/TopicCard';
import { useTheme } from '@/theme';
import { EmptyState, ErrorRetry, SkeletonList } from '@/ui';

import { clubKeys } from './data';

export function ClubTopics({ clubId, member, onPost }: { clubId: string; member: boolean; onPost: () => void }) {
  const { c } = useTheme();
  const { t } = useTranslation('clubs');
  const q = useInfiniteQuery({
    queryKey: clubKeys.topics(clubId),
    queryFn: ({ pageParam }) => clubsApi.topics(clubId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const topics = flat(q.data);
  const slow = useSlow(q.isLoading);
  if (q.isLoading && !slow) return <SkeletonList count={3} height={120} />;
  if (q.isError || slow)
    return errorCode(q.error) === 'forbidden' ? <EmptyState icon="lock" title={t('chat.membersOnlyTitle')} message={t('chat.membersOnly')} /> : <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void q.refetch()} />;
  if (topics.length === 0) return <EmptyState icon="megaphone" title={t('topics.emptyTitle')} message={member ? t('topics.empty') : t('topics.emptyVisitor')} actionLabel={member ? t('topics.post') : undefined} onAction={onPost} />;
  return (
    <FlatList
      data={topics}
      keyExtractor={(x) => x.id}
      contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
      refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => void q.refetch()} tintColor={c.primary} colors={[c.primary]} />}
      onEndReachedThreshold={0.4}
      onEndReached={() => {
        if (q.hasNextPage && !q.isFetchingNextPage) void q.fetchNextPage();
      }}
      renderItem={({ item }) => <TopicCard topic={item} />}
    />
  );
}
