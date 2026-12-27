// P6 Settings → Archived and cleared chats: chats the person deleted for themselves, with "Put back".
// Putting a chat back does not bring back the messages cleared with it.
import { useInfiniteQuery, useMutation, type InfiniteData } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { FlatList, RefreshControl, View } from 'react-native';

import { chatsApi } from '@/api/chats';
import type { Page } from '@/api/client';
import type { Conversation } from '@/api/models';
import { avatarUri } from '@/features/chats/format';
import { LoadMore, explain, fmtDate, showError, useSlow } from '@/features/profile/shared';
import { useOnline } from '@/lib/online';
import { queryClient } from '@/state/query';
import { useUI } from '@/state/ui';
import { useTheme } from '@/theme';
import { Avatar, Button, EmptyState, ErrorRetry, Screen, SkeletonList, Text, TopBar } from '@/ui';

const KEY = ['conversations', 'removed', ''] as const;
type Pages = InfiniteData<Page<Conversation>, string | null>;

export default function P6RemovedChats() {
  const { t } = useTranslation('profile');
  const { c } = useTheme();
  const online = useOnline();
  const list = useInfiniteQuery({
    queryKey: KEY,
    queryFn: ({ pageParam }) => chatsApi.list({ tab: 'removed', cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const slow = useSlow(list.isPending);
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];

  const restore = useMutation({
    mutationFn: (conv: Conversation) => chatsApi.restore(conv.id),
    onSuccess: (_d, conv) => {
      queryClient.setQueryData(KEY, (old: Pages | undefined) => (old ? { ...old, pages: old.pages.map((page) => ({ ...page, items: page.items.filter((r) => r.id !== conv.id) })) } : old));
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      useUI.getState().toast(t('removedChats.restored', { name: conv.peer?.nickname ?? t('common:unavailableUser') }), 'success', { label: t('removedChats.open'), onPress: () => router.push(`/chat/${conv.id}`) });
    },
    onError: (e) => showError(e),
  });

  return (
    <Screen header={<TopBar title={t('settings.archived')} back />}>
      {list.isPending ? (
        slow || !online ? (
          <ErrorRetry title={online ? t('common:error.loadTitle') : t('common:offline')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void list.refetch()} />
        ) : (
          <SkeletonList count={5} height={56} />
        )
      ) : list.isError && !rows.length ? (
        <ErrorRetry title={t('common:error.loadTitle')} message={explain(list.error)} retryLabel={t('common:retry')} onRetry={() => void list.refetch()} />
      ) : !rows.length ? (
        <EmptyState icon="chat" title={t('removedChats.empty')} message={t('settings.archivedBody')} actionLabel={t('blocked.back')} onAction={() => router.back()} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.id}
          refreshControl={<RefreshControl refreshing={list.isRefetching && !list.isFetchingNextPage} onRefresh={() => void list.refetch()} tintColor={c.primary} colors={[c.primary]} />}
          ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: c.line, marginLeft: 80 }} />}
          contentContainerStyle={{ paddingVertical: 8, paddingBottom: 32 }}
          renderItem={({ item }) => {
            const name = item.peer?.nickname ?? t('common:unavailableUser');
            return (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, minHeight: 68 }}>
                <Avatar name={name} uri={avatarUri(item.peer)} size={48} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text weight="bold" numberOfLines={1}>
                    {name}
                  </Text>
                  <Text variant="caption" color="ink2">
                    {t('removedChats.lastActive', { date: fmtDate(item.updatedAt) })}
                  </Text>
                </View>
                <Button label={t('removedChats.restore')} kind="outline" height={36} disabled={!online} loading={restore.isPending && restore.variables?.id === item.id} accessibilityLabel={t('removedChats.restoreName', { name })} onPress={() => restore.mutate(item)} />
              </View>
            );
          }}
          ListFooterComponent={
            <View style={{ paddingHorizontal: 20 }}>
              <LoadMore visible={!!list.hasNextPage} loading={list.isFetchingNextPage} onPress={() => void list.fetchNextPage()} />
              <Text variant="caption" color="ink3" align="center" style={{ marginTop: 16 }}>
                {t('removedChats.note')}
              </Text>
            </View>
          }
        />
      )}
    </Screen>
  );
}
