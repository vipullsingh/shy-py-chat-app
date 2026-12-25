// P5 Visitors. Spec: docs/screens/P5.md. Design: design/screens/light/P5-*.svg
import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, RefreshControl, ScrollView, View } from 'react-native';

import { profileApi, type VisitorRow } from '@/api/profile';
import { LoadMore, explain, fmtNum, go, openPlus, qk, timeAgo, useMoneyEnabled, useSlow } from '@/features/profile/shared';
import { useOnline } from '@/lib/online';
import { useLimit } from '@/state/auth';
import { useBadges } from '@/state/badges';
import { useCall } from '@/state/call';
import { queryClient } from '@/state/query';
import { useTheme } from '@/theme';
import { Avatar, Button, Card, EmptyState, ErrorRetry, Icon, ListRow, Screen, SectionLabel, SkeletonList, Tag, Text, TopBar } from '@/ui';

function Total({ total, days }: { total: number; days: number }) {
  const { t } = useTranslation('profile');
  return (
    <View style={{ alignItems: 'center', gap: 2, paddingVertical: 16 }} accessible accessibilityLabel={t('visitors.totalLabel', { count: total, days })}>
      <Text variant="display" size={44}>
        {fmtNum(total)}
      </Text>
      <Text color="ink2" align="center">
        {t('visitors.total', { days })}
      </Text>
    </View>
  );
}

function Footnote() {
  const { t } = useTranslation('profile');
  return (
    <Text variant="caption" color="ink3" align="center" style={{ paddingHorizontal: 20, marginTop: 16 }}>
      {t('visitors.rule')}
    </Text>
  );
}

function Locked({ total, days }: { total: number; days: number }) {
  const { t } = useTranslation('profile');
  const { c } = useTheme();
  const money = useMoneyEnabled();
  const inCall = useCall((s) => !!s.current);
  const shown = Math.min(total, 6);
  return (
    <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }} showsVerticalScrollIndicator={false}>
      <Total total={total} days={days} />
      {shown ? (
        <View>
          <SectionLabel>{t('visitors.recent')}</SectionLabel>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }} accessible accessibilityLabel={t('visitors.hidden')}>
            {Array.from({ length: shown }, (_, i) => (
              <Avatar key={i} name={String.fromCharCode(65 + i * 3)} size={48} blur />
            ))}
          </View>
        </View>
      ) : null}
      {money ? (
        <Card tone="accent" style={{ gap: 10 }}>
          <Tag label={t('common:plus')} tone="gold" icon="crown" style={{ transform: [{ rotate: '-2deg' }] }} />
          <Text variant="heading">{t('visitors.offerTitle')}</Text>
          {[t('visitors.offer1', { days }), t('visitors.offer2')].map((line) => (
            <View key={line} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
              <Icon name="check" size={18} color={c.accentInk} />
              <Text variant="label" weight="medium" style={{ flex: 1 }}>
                {line}
              </Text>
            </View>
          ))}
          <Button label={t('visitors.offerAction')} disabled={inCall} onPress={() => openPlus('visitors')} style={{ marginTop: 4 }} />
        </Card>
      ) : (
        <Card tone="muted">
          <Text color="ink2">{t('visitors.countOnly')}</Text>
        </Card>
      )}
      <Footnote />
    </ScrollView>
  );
}

function Row({ row }: { row: VisitorRow }) {
  const { t } = useTranslation('profile');
  const when = timeAgo(row.lastVisitAt);
  return <ListRow avatar={{ name: row.user.nickname, uri: row.user.avatar.url, online: row.user.online }} title={row.user.nickname} sub={row.count > 1 ? t('visitors.rowMany', { when, count: row.count }) : when} onPress={() => go(`/user/${row.user.id}`)} />;
}

export default function P5Visitors() {
  const { t } = useTranslation('profile');
  const { c } = useTheme();
  const online = useOnline();
  const days = useLimit('visitorsDays', 30);
  const list = useInfiniteQuery({
    queryKey: qk.visitors,
    queryFn: ({ pageParam }) => profileApi.visitors(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const slow = useSlow(list.isPending);

  // Seeing the list clears the "new visitors" dot.
  const loaded = list.isSuccess;
  useEffect(() => {
    if (!loaded) return;
    useBadges.getState().set('profile', null);
    void queryClient.invalidateQueries({ queryKey: qk.me });
  }, [loaded]);

  const first = list.data?.pages[0];
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <Screen header={<TopBar title={t('visitors.title')} back />}>
      {!first ? (
        list.isError || slow || !online ? (
          <ErrorRetry title={online ? t('common:error.loadTitle') : t('common:offline')} message={list.isError ? explain(list.error) : t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void list.refetch()} />
        ) : (
          <SkeletonList count={6} height={56} />
        )
      ) : first.locked ? (
        <Locked total={first.total} days={days} />
      ) : !rows.length ? (
        <EmptyState icon="eye" title={t('visitors.empty')} message={t('visitors.emptyBody', { days })} actionLabel={t('topics.post')} onAction={() => go('/topic/new')} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.user.id}
          renderItem={({ item }) => <Row row={item} />}
          ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: c.line, marginLeft: 66 }} />}
          refreshControl={<RefreshControl refreshing={list.isRefetching && !list.isFetchingNextPage} onRefresh={() => void list.refetch()} tintColor={c.primary} colors={[c.primary]} />}
          ListHeaderComponent={<Total total={first.total} days={days} />}
          ListFooterComponent={
            <View style={{ paddingHorizontal: 20 }}>
              <LoadMore visible={!!list.hasNextPage} loading={list.isFetchingNextPage} onPress={() => void list.fetchNextPage()} />
              <Footnote />
            </View>
          }
          contentContainerStyle={{ paddingBottom: 32 }}
        />
      )}
    </Screen>
  );
}
