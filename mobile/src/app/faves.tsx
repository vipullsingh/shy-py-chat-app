// P4 Faves. Spec: docs/screens/P4.md. Design: design/screens/light/P4-*.svg
import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Platform, Pressable, RefreshControl, View } from 'react-native';

import type { Page } from '@/api/client';
import { profileApi, type FaveRow } from '@/api/profile';
import { LoadMore, explain, fmtNum, go, qk, showError, useMeQuery, useSlow } from '@/features/profile/shared';
import { useOnline } from '@/lib/online';
import { useSocketEvent } from '@/realtime/socket';
import { useLimit } from '@/state/auth';
import { toast, useUI } from '@/state/ui';
import { useTheme } from '@/theme';
import { Avatar, Button, Dialog, EmptyState, ErrorRetry, Icon, IconButton, ListRow, RatingText, Screen, Sheet, SkeletonList, Tabs, Tag, Text, TopBar } from '@/ui';

type Tab = 'mine' | 'fans';
type Pages = InfiniteData<Page<FaveRow>, string | null>;
const afterSheet = (fn: () => void) => setTimeout(fn, Platform.OS === 'ios' ? 420 : 60);

function Row({ row, onTalk, onMenu, disabled }: { row: FaveRow; onTalk: () => void; onMenu: () => void; disabled: boolean }) {
  const { t } = useTranslation('profile');
  const { c } = useTheme();
  const u = row.user;
  const status = u.inCall ? t('status.inCall') : u.available ? t('status.available') : u.online ? t('status.online') : t('status.offline');
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 20, paddingRight: 8, minHeight: 68 }}>
      <Pressable onPress={() => go(`/user/${u.id}`)} accessibilityRole="button" accessibilityLabel={`${u.nickname}, ${status}`} accessibilityHint={t('faves.openHint')} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }}>
        <Avatar name={u.nickname} uri={u.avatar.url} size={48} online={u.online} ring={u.available && !u.inCall} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text weight="bold" numberOfLines={1} style={{ flexShrink: 1 }}>
              {u.nickname}
            </Text>
            {u.plus ? <Tag label={t('common:plus')} tone="gold" /> : null}
            <RatingText value={u.rating} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            {u.available && !u.inCall ? <Icon name="mic" size={14} color={c.goodInk} /> : u.inCall ? <Icon name="phone" size={14} color={c.ink2} /> : null}
            <Text variant="caption" weight={u.available && !u.inCall ? 'bold' : 'regular'} color={u.available && !u.inCall ? 'goodInk' : 'ink2'} numberOfLines={1}>
              {status}
            </Text>
          </View>
        </View>
      </Pressable>
      <Button label={t('faves.talk')} kind="soft" height={36} disabled={disabled || u.inCall} accessibilityLabel={t('faves.talkTo', { name: u.nickname })} onPress={onTalk} />
      <IconButton icon="more" label={t('faves.more', { name: u.nickname })} onPress={onMenu} color={c.ink2} />
    </View>
  );
}

export default function P4Faves() {
  const { t } = useTranslation('profile');
  const { c } = useTheme();
  const online = useOnline();
  const client = useQueryClient();
  const me = useMeQuery();
  const favesMax = useLimit('favesMax', 500);
  const [tab, setTab] = useState<Tab>('mine');
  const [menu, setMenu] = useState<FaveRow | null>(null);
  const [confirm, setConfirm] = useState<FaveRow | null>(null);

  const list = useInfiniteQuery({
    queryKey: qk.faves(tab),
    queryFn: ({ pageParam }) => profileApi.faves(tab, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const slow = useSlow(list.isPending);
  // Available people first (the server sorts too; this keeps the order right after live presence changes).
  const free = (r: FaveRow) => Number(r.user.available && !r.user.inCall);
  const rows = (list.data?.pages.flatMap((p) => p.items) ?? []).slice().sort((a, b) => free(b) - free(a));

  useSocketEvent<{ userId: string; online: boolean; available: boolean; inCall: boolean }>('presence', (p) => {
    if (!p?.userId) return;
    for (const key of ['mine', 'fans'] as const) {
      client.setQueryData(qk.faves(key), (old: Pages | undefined) => (old ? { ...old, pages: old.pages.map((page) => ({ ...page, items: page.items.map((r) => (r.user.id === p.userId ? { ...r, user: { ...r.user, online: p.online, available: p.available, inCall: p.inCall } } : r)) })) } : old));
    }
  });

  const remove = useMutation({
    mutationFn: (v: { row: FaveRow; tab: Tab }) => (v.tab === 'mine' ? profileApi.removeFave(v.row.user.id) : profileApi.removeFan(v.row.user.id)),
    onSuccess: (_d, v) => {
      setConfirm(null);
      client.setQueryData(qk.faves(v.tab), (old: Pages | undefined) => (old ? { ...old, pages: old.pages.map((page) => ({ ...page, items: page.items.filter((r) => r.user.id !== v.row.user.id) })) } : old));
      void client.invalidateQueries({ queryKey: qk.me });
      void client.invalidateQueries({ queryKey: qk.user(v.row.user.id) });
      toast(v.tab === 'mine' ? t('faves.removed', { name: v.row.user.nickname }) : t('faves.removedMe', { name: v.row.user.nickname }), 'success');
    },
    onError: (e) => {
      setConfirm(null);
      showError(e);
    },
  });

  const talk = (row: FaveRow) => useUI.getState().openTalkRequest({ userId: row.user.id, nickname: row.user.nickname, avatarUrl: row.user.avatar.url, rating: row.user.rating, source: 'faves' });
  const pick = (fn: () => void) => {
    setMenu(null);
    afterSheet(fn);
  };
  const mineCount = me.data?.favesCount;

  return (
    <Screen header={<TopBar title={t('faves.title')} back />}>
      <Tabs
        options={[
          { value: 'mine', label: t('faves.mine'), count: mineCount },
          { value: 'fans', label: t('faves.fans') },
        ]}
        value={tab}
        onChange={setTab}
      />
      {list.isPending ? (
        slow || !online ? (
          <ErrorRetry title={online ? t('common:error.loadTitle') : t('common:offline')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void list.refetch()} />
        ) : (
          <SkeletonList count={6} height={56} />
        )
      ) : list.isError && !rows.length ? (
        <ErrorRetry title={t('common:error.loadTitle')} message={explain(list.error)} retryLabel={t('common:retry')} onRetry={() => void list.refetch()} />
      ) : !rows.length ? (
        tab === 'mine' ? (
          <EmptyState icon="heart" title={t('faves.emptyMine')} message={t('faves.emptyMineBody')} actionLabel={t('faves.findPeople')} onAction={() => go('/(tabs)/carousel')} />
        ) : (
          <EmptyState icon="heart" title={t('faves.emptyFans')} message={t('faves.emptyFansBody')} actionLabel={t('topics.post')} onAction={() => go('/topic/new')} />
        )
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.user.id}
          renderItem={({ item }) => <Row row={item} disabled={!online} onTalk={() => talk(item)} onMenu={() => setMenu(item)} />}
          ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: c.line, marginLeft: 80 }} />}
          refreshControl={<RefreshControl refreshing={list.isRefetching && !list.isFetchingNextPage} onRefresh={() => void list.refetch()} tintColor={c.primary} colors={[c.primary]} />}
          contentContainerStyle={{ paddingVertical: 8, paddingBottom: 32 }}
          ListFooterComponent={
            <View style={{ paddingHorizontal: 20, gap: 8 }}>
              <LoadMore visible={!!list.hasNextPage} loading={list.isFetchingNextPage} onPress={() => void list.fetchNextPage()} />
              <Text variant="caption" color="ink3" align="center" style={{ marginTop: 12 }}>
                {tab === 'mine' && mineCount != null ? t('faves.limit', { count: fmtNum(mineCount), max: fmtNum(favesMax) }) : t('faves.fansNote')}
              </Text>
            </View>
          }
        />
      )}

      <Sheet visible={!!menu} onClose={() => setMenu(null)} title={menu?.user.nickname}>
        {menu ? (
          <View style={{ marginHorizontal: -16, paddingBottom: 8 }}>
            <ListRow icon="user" title={t('faves.viewProfile')} chevron={false} onPress={() => pick(() => go(`/user/${menu.user.id}`))} />
            <ListRow icon="chat" title={t('faves.message')} chevron={false} onPress={() => pick(() => go(`/user/${menu.user.id}?compose=1`))} />
            <ListRow icon="heart" title={tab === 'mine' ? t('faves.remove') : t('faves.removeMe')} sub={tab === 'mine' ? t('faves.removeSub') : t('faves.removeMeSub')} chevron={false} onPress={() => pick(() => setConfirm(menu))} />
            <ListRow icon="flag" title={t('p2.report', { name: menu.user.nickname })} chevron={false} danger onPress={() => pick(() => useUI.getState().openReport({ type: 'profile', id: menu.user.id, userId: menu.user.id, nickname: menu.user.nickname }))} />
            <ListRow icon="block" title={t('p2.block', { name: menu.user.nickname })} chevron={false} danger onPress={() => pick(() => useUI.getState().openBlock({ userId: menu.user.id, nickname: menu.user.nickname, onBlocked: () => {} }))} />
          </View>
        ) : null}
      </Sheet>

      <Dialog
        visible={!!confirm}
        onClose={() => setConfirm(null)}
        title={confirm ? (tab === 'mine' ? t('faves.removeTitle', { name: confirm.user.nickname }) : t('faves.removeMeTitle', { name: confirm.user.nickname })) : undefined}
        message={tab === 'mine' ? t('faves.removeSub') : t('faves.removeMeSub')}
        actions={
          <>
            <Button label={t('common:remove')} kind="dangerSoft" loading={remove.isPending} disabled={!online} onPress={() => confirm && remove.mutate({ row: confirm, tab })} />
            <Button label={t('common:cancel')} kind="outline" onPress={() => setConfirm(null)} />
          </>
        }
      />
    </Screen>
  );
}
