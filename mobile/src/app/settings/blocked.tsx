// P6 Settings → Blocked people: list with Unblock. Unblocking does not restore Faves.
import { useInfiniteQuery, useMutation, type InfiniteData } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { FlatList, RefreshControl, View } from 'react-native';

import type { Page } from '@/api/client';
import { safetyApi } from '@/api/safety';
import { settingsApi, type BlockRow } from '@/api/settings';
import { LoadMore, explain, fmtDate, qk, showError, useSlow } from '@/features/profile/shared';
import { useOnline } from '@/lib/online';
import { queryClient } from '@/state/query';
import { toast } from '@/state/ui';
import { useTheme } from '@/theme';
import { Avatar, Button, EmptyState, ErrorRetry, Screen, SkeletonList, Text, TopBar } from '@/ui';

const KEY = [...qk.blocks, 'list'] as const;
type Pages = InfiniteData<Page<BlockRow>, string | null>;

export default function P6BlockedPeople() {
  const { t } = useTranslation('profile');
  const { c } = useTheme();
  const online = useOnline();
  const list = useInfiniteQuery({
    queryKey: KEY,
    queryFn: ({ pageParam }) => settingsApi.blocks(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const slow = useSlow(list.isPending);
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];

  const unblock = useMutation({
    mutationFn: (row: BlockRow) => safetyApi.unblock(row.user.id),
    onSuccess: (_d, row) => {
      queryClient.setQueryData(KEY, (old: Pages | undefined) => (old ? { ...old, pages: old.pages.map((page) => ({ ...page, items: page.items.filter((r) => r.user.id !== row.user.id) })) } : old));
      void queryClient.invalidateQueries({ queryKey: qk.blocks });
      void queryClient.invalidateQueries({ queryKey: qk.user(row.user.id) });
      toast(t('blocked.unblocked', { name: row.user.nickname }), 'success');
    },
    onError: (e) => showError(e),
  });

  return (
    <Screen header={<TopBar title={t('blocked.title')} back />}>
      {list.isPending ? (
        slow || !online ? (
          <ErrorRetry title={online ? t('common:error.loadTitle') : t('common:offline')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void list.refetch()} />
        ) : (
          <SkeletonList count={5} height={56} />
        )
      ) : list.isError && !rows.length ? (
        <ErrorRetry title={t('common:error.loadTitle')} message={explain(list.error)} retryLabel={t('common:retry')} onRetry={() => void list.refetch()} />
      ) : !rows.length ? (
        <EmptyState icon="block" title={t('blocked.empty')} message={t('blocked.emptyBody')} actionLabel={t('blocked.back')} onAction={() => router.back()} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.user.id}
          refreshControl={<RefreshControl refreshing={list.isRefetching && !list.isFetchingNextPage} onRefresh={() => void list.refetch()} tintColor={c.primary} colors={[c.primary]} />}
          ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: c.line, marginLeft: 80 }} />}
          contentContainerStyle={{ paddingVertical: 8, paddingBottom: 32 }}
          renderItem={({ item }) => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, minHeight: 68 }}>
              <Avatar name={item.user.nickname} uri={item.user.avatar.url} size={48} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text weight="bold" numberOfLines={1}>
                  {item.user.nickname}
                </Text>
                <Text variant="caption" color="ink2">
                  {t('blocked.since', { date: fmtDate(item.since) })}
                </Text>
              </View>
              <Button label={t('blocked.unblock')} kind="outline" height={36} disabled={!online} loading={unblock.isPending && unblock.variables?.user.id === item.user.id} accessibilityLabel={t('blocked.unblockName', { name: item.user.nickname })} onPress={() => unblock.mutate(item)} />
            </View>
          )}
          ListFooterComponent={
            <View style={{ paddingHorizontal: 20 }}>
              <LoadMore visible={!!list.hasNextPage} loading={list.isFetchingNextPage} onPress={() => void list.fetchNextPage()} />
              <Text variant="caption" color="ink3" align="center" style={{ marginTop: 16 }}>
                {t('blocked.note')}
              </Text>
            </View>
          }
        />
      )}
    </Screen>
  );
}
