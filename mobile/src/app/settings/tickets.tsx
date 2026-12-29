// P6 Settings → My requests: the complaints sent to the Grievance Officer and the support requests,
// each with its ticket number, its deadline while open, and the reply once staff have answered.
import { useInfiniteQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { FlatList, RefreshControl, View } from 'react-native';

import { settingsApi, type MyTicket } from '@/api/settings';
import { LoadMore, explain, fmtDate, qk, useSlow } from '@/features/profile/shared';
import { useOnline } from '@/lib/online';
import { useTheme } from '@/theme';
import { Card, EmptyState, ErrorRetry, Screen, SkeletonList, Tag, Text, TopBar } from '@/ui';

function TicketCard({ item }: { item: MyTicket }) {
  const { t } = useTranslation('profile');
  const { c } = useTheme();
  const open = item.status === 'open';
  return (
    <Card style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <Tag label={t(open ? 'tickets.open' : 'tickets.answered')} tone={open ? 'muted' : 'good'} icon={open ? 'clock' : 'check'} />
        <Text variant="caption" color="ink2" selectable>
          {item.ticket}
        </Text>
      </View>
      <Text weight="bold">{item.subject}</Text>
      <Text variant="caption" color="ink2">
        {t(item.kind === 'grievance' ? 'tickets.sentGrievance' : 'tickets.sentContact', { date: fmtDate(item.createdAt) })}
        {open && item.dueAt ? ` · ${t('tickets.due', { date: fmtDate(item.dueAt) })}` : ''}
      </Text>
      <Text color="ink2">{item.text}</Text>
      {item.reply ? (
        <View style={{ borderRadius: 14, backgroundColor: c.surface2, padding: 14, gap: 4 }}>
          <Text variant="caption" weight="bold">
            {item.repliedAt ? t('tickets.replyOn', { date: fmtDate(item.repliedAt) }) : t('tickets.reply')}
          </Text>
          <Text selectable>{item.reply}</Text>
        </View>
      ) : null}
    </Card>
  );
}

export default function P6MyRequests() {
  const { t } = useTranslation('profile');
  const { c } = useTheme();
  const online = useOnline();
  const list = useInfiniteQuery({
    queryKey: qk.tickets,
    queryFn: ({ pageParam }) => settingsApi.tickets(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const slow = useSlow(list.isPending);
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <Screen header={<TopBar title={t('tickets.title')} back />}>
      {list.isPending ? (
        slow || !online ? (
          <ErrorRetry title={online ? t('common:error.loadTitle') : t('common:offline')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void list.refetch()} />
        ) : (
          <SkeletonList count={3} height={120} />
        )
      ) : list.isError && !rows.length ? (
        <ErrorRetry title={t('common:error.loadTitle')} message={explain(list.error)} retryLabel={t('common:retry')} onRetry={() => void list.refetch()} />
      ) : !rows.length ? (
        <EmptyState icon="doc" title={t('tickets.empty')} message={t('tickets.emptyBody')} actionLabel={t('tickets.contact')} onAction={() => router.replace('/settings/contact')} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.ticket}
          refreshControl={<RefreshControl refreshing={list.isRefetching && !list.isFetchingNextPage} onRefresh={() => void list.refetch()} tintColor={c.primary} colors={[c.primary]} />}
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
          renderItem={({ item }) => <TicketCard item={item} />}
          ListFooterComponent={<LoadMore visible={!!list.hasNextPage} loading={list.isFetchingNextPage} onPress={() => void list.fetchNextPage()} />}
        />
      )}
    </Screen>
  );
}
