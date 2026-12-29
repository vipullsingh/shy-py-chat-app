// K1 Clubs. Spec: docs/screens/K1.md. Design: design/screens/light/K1-*.svg
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshControl, ScrollView, View } from 'react-native';

import type { ClubBrief } from '@/api/models';
import { ActionSheet } from '@/features/chats/ActionSheet';
import { flat } from '@/features/chats/data';
import { useDebounced, useSlow } from '@/features/chats/format';
import { DiscoverCard, LiveTile, MyClubRow } from '@/features/clubs/ClubCards';
import { useClubActions, useClubList } from '@/features/clubs/data';
import { useMeta, useNames } from '@/features/onboarding/useMeta';
import { useTabBarSpace } from '@/lib/layout';
import { useOnline } from '@/lib/online';
import { useSocketEvent } from '@/realtime/socket';
import { useBadges, useConfig, useUI } from '@/state';
import { useTheme } from '@/theme';
import { Button, Card, Chip, Dialog, EmptyState, ErrorRetry, Field, Screen, SectionLabel, Skeleton, SkeletonList, Text, TopBar } from '@/ui';

export default function K1Clubs() {
  const bottomPad = useTabBarSpace() + 16;
  const { c } = useTheme();
  const { t } = useTranslation('clubs');
  const names = useNames();
  const online = useOnline();
  const enabled = useConfig().features?.clubs !== false;
  const meta = useMeta().data;
  const [category, setCategory] = useState('');
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const q = useDebounced(searching ? query.trim() : '', 300);
  const [menu, setMenu] = useState<ClubBrief | null>(null);
  const [confirmLeave, setConfirmLeave] = useState<ClubBrief | null>(null);
  const [joiningId, setJoiningId] = useState<string | null>(null);

  const live = useClubList('live', { enabled });
  const mine = useClubList('mine', { enabled });
  const discover = useClubList('discover', { category, q, enabled });
  const myClubs = flat(mine.data);
  const noClubs = mine.isSuccess && myClubs.length === 0;
  const suggested = useClubList('suggested', { enabled: enabled && noClubs });
  const liveClubs = flat(live.data).filter((x) => x.live);
  const found = flat(discover.data);
  const { join, leave, mute } = useClubActions();

  const firstLoad = mine.isLoading || (discover.isLoading && !discover.data);
  const slow = useSlow(firstLoad);
  const failed = mine.isError && discover.isError;
  const refreshing = (mine.isRefetching || discover.isRefetching || live.isRefetching) && !discover.isFetchingNextPage;
  const refetch = () => {
    void live.refetch();
    void mine.refetch();
    void discover.refetch();
    if (noClubs) void suggested.refetch();
  };

  // Clubs tab dot: a joined club is live (PRD section 2).
  const anyLive = myClubs.some((x) => x.live);
  useEffect(() => {
    if (mine.isSuccess) useBadges.getState().set('clubs', anyLive ? 'dot' : null);
  }, [anyLive, mine.isSuccess]);
  useSocketEvent<{ clubs?: boolean }>('badges', (b) => {
    if (typeof b?.clubs === 'boolean') {
      useBadges.getState().set('clubs', b.clubs ? 'dot' : null);
      void live.refetch();
      void mine.refetch();
    }
  });

  const open = (club: ClubBrief) => router.push(`/club/${club.id}`);
  const doJoin = (club: ClubBrief) => {
    setJoiningId(club.id);
    join.mutate(club, { onSettled: () => setJoiningId(null) });
  };
  const card = (club: ClubBrief) => <DiscoverCard key={club.id} club={club} onPress={() => open(club)} onJoin={() => doJoin(club)} joining={joiningId === club.id} disabled={!online} />;

  if (!enabled)
    return (
      <Screen edges={['top']} header={<TopBar title={t('home.title')} large />}>
        <EmptyState icon="users" title={t('home.soonTitle')} message={t('home.soon')} actionLabel={t('home.soonAction')} onAction={() => router.navigate('/')} />
      </Screen>
    );

  const header = (
    <>
      <TopBar
        title={t('home.title')}
        large
        right={[
          { icon: searching ? 'close' : 'search', label: searching ? t('home.closeSearch') : t('home.search'), onPress: () => { setSearching((s) => !s); setQuery(''); } },
          { icon: 'plus', label: t('home.create'), onPress: () => router.push('/club/new') },
        ]}
      />
      {searching ? <Field icon="search" placeholder={t('home.searchPlaceholder')} value={query} onChangeText={setQuery} autoFocus returnKeyType="search" height={44} style={{ marginHorizontal: 20, marginBottom: 8 }} rightIcon={query ? 'close' : undefined} rightLabel={t('home.clearSearch')} onRightPress={() => setQuery('')} /> : null}
    </>
  );

  let body;
  if (firstLoad && !slow)
    body = (
      <View>
        <View style={{ flexDirection: 'row', gap: 10, padding: 16 }}>
          <Skeleton width={156} height={150} radius={22} />
          <Skeleton width={156} height={150} radius={22} />
        </View>
        <SkeletonList count={4} height={72} />
      </View>
    );
  else if (failed || (firstLoad && slow)) body = <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={refetch} />;
  else if (searching && q)
    body = (
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: bottomPad, flexGrow: 1 }}>
        {discover.isFetching && found.length === 0 ? <SkeletonList count={3} height={88} style={{ padding: 0 }} /> : found.length === 0 ? <EmptyState icon="search" title={t('home.noResultsTitle')} message={t('home.noResults', { query: q })} actionLabel={t('home.create')} onAction={() => router.push('/club/new')} /> : found.map(card)}
      </ScrollView>
    );
  else
    body = (
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: bottomPad }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refetch} tintColor={c.primary} colors={[c.primary]} />}
        scrollEventThrottle={200}
        onScroll={({ nativeEvent: e }) => {
          if (e.contentOffset.y + e.layoutMeasurement.height > e.contentSize.height - 400 && discover.hasNextPage && !discover.isFetchingNextPage) void discover.fetchNextPage();
        }}>
        {liveClubs.length > 0 ? (
          <View style={{ marginTop: 8 }}>
            <SectionLabel style={{ marginHorizontal: 20 }}>{t('home.liveNow')}</SectionLabel>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }}>
              {liveClubs.map((club) => (
                <LiveTile key={club.id} club={club} onPress={() => open(club)} />
              ))}
            </ScrollView>
          </View>
        ) : null}

        <View style={{ marginTop: 20, paddingHorizontal: 16 }}>
          <SectionLabel style={{ marginHorizontal: 4 }}>{t('home.myClubs')}</SectionLabel>
          {mine.isError ? (
            <Card tone="muted">
              <Text color="ink2">{t('home.myClubsError')}</Text>
              <Button label={t('common:retry')} kind="outline" height={36} onPress={() => void mine.refetch()} style={{ marginTop: 10 }} />
            </Card>
          ) : noClubs ? (
            <View style={{ gap: 10 }}>
              <Card tone="soft">
                <Text weight="bold">{t('home.noClubsTitle')}</Text>
                <Text variant="label" weight="regular" color="ink2" style={{ marginTop: 4 }}>
                  {t('home.noClubs')}
                </Text>
              </Card>
              {suggested.isLoading ? <SkeletonList count={3} height={88} style={{ padding: 0 }} /> : flat(suggested.data).slice(0, 3).map(card)}
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              {myClubs.map((club) => (
                <MyClubRow key={club.id} club={club} onPress={() => open(club)} onLongPress={() => setMenu(club)} />
              ))}
            </View>
          )}
        </View>

        <View style={{ marginTop: 24 }}>
          <SectionLabel style={{ marginHorizontal: 20 }}>{t('home.discover')}</SectionLabel>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 8, paddingBottom: 12 }}>
            <Chip label={t('home.allCategories')} active={category === ''} onPress={() => setCategory('')} />
            {(meta?.clubCategories ?? []).map((k) => (
              <Chip key={k.key} label={names.clubCategory(k.key)} active={category === k.key} onPress={() => setCategory(k.key)} />
            ))}
          </ScrollView>
          <View style={{ paddingHorizontal: 16, gap: 10 }}>
            {discover.isLoading || (discover.isFetching && found.length === 0) ? (
              <SkeletonList count={3} height={88} style={{ padding: 0 }} />
            ) : discover.isError ? (
              <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void discover.refetch()} style={{ flex: 0, padding: 16 }} />
            ) : found.length === 0 ? (
              <EmptyState icon="users" title={t('home.discoverEmptyTitle')} message={t('home.discoverEmpty')} actionLabel={t('home.create')} onAction={() => router.push('/club/new')} style={{ flex: 0, padding: 16 }} />
            ) : (
              found.map(card)
            )}
            {discover.isFetchingNextPage ? <Skeleton height={88} radius={22} /> : null}
          </View>
        </View>
      </ScrollView>
    );

  return (
    <Screen edges={['top']} header={header}>
      {body}
      <ActionSheet
        visible={!!menu}
        onClose={() => setMenu(null)}
        title={menu?.name}
        actions={
          menu
            ? [
                { key: 'mute', icon: 'moon', label: menu.muted ? t('menu.unmute') : t('menu.mute'), sub: menu.muted ? undefined : t('menu.muteHint'), disabled: !online, onPress: () => mute.mutate({ club: menu, muted: !menu.muted }) },
                menu.myRole !== 'leader' && { key: 'leave', icon: 'logout', label: t('menu.leave'), disabled: !online, onPress: () => setConfirmLeave(menu) },
                { key: 'report', icon: 'flag', label: t('menu.report'), danger: true, onPress: () => useUI.getState().openReport({ type: 'club', id: menu.id, nickname: menu.name }) },
              ]
            : []
        }
      />
      <Dialog
        visible={!!confirmLeave}
        onClose={() => setConfirmLeave(null)}
        title={t('leave.title', { name: confirmLeave?.name ?? '' })}
        message={t('leave.message')}
        actions={
          <>
            <Button
              label={t('menu.leave')}
              kind="outline"
              icon="logout"
              onPress={() => {
                if (confirmLeave) leave.mutate(confirmLeave);
                setConfirmLeave(null);
              }}
            />
            <Button label={t('common:cancel')} kind="ghost" onPress={() => setConfirmLeave(null)} />
          </>
        }
      />
    </Screen>
  );
}
