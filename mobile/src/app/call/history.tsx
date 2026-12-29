// C8 Call history. Spec: docs/screens/C8.md. Design: design/screens/dark/C8-call-history.svg
import { useInfiniteQuery, type InfiniteData } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';

import { callKeys, callsApi, type Call } from '@/api/calls';
import { errorMessage, type Page } from '@/api/client';
import { MessageRequestDialog } from '@/features/calls/MessageRequestDialog';
import { avatarUri } from '@/features/calls/util';
import { useOnline } from '@/lib/online';
import { useLimit } from '@/state/auth';
import { queryClient } from '@/state/query';
import { toast, useUI } from '@/state/ui';
import { useTheme } from '@/theme';
import { Avatar, EmptyState, ErrorRetry, Icon, IconButton, ListGroup, ListRow, Screen, Sheet, SkeletonList, SwipeRow, Text, TopBar, useSlow } from '@/ui';

type Pages = InfiniteData<Page<Call>, string | null>;

const patchHistory = (fn: (items: Call[]) => Call[]) => queryClient.setQueryData<Pages>(callKeys.history, (old) => (old ? { ...old, pages: old.pages.map((p) => ({ ...p, items: fn(p.items) })) } : old));

function dayLabel(iso: string | null, lang: string, t: (k: string) => string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(d)) / 86_400_000);
  if (days === 0) return t('history.today');
  if (days === 1) return t('history.yesterday');
  try {
    return d.toLocaleDateString(lang, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  } catch {
    return d.toDateString();
  }
}

export default function C8CallHistory() {
  const { t, i18n } = useTranslation('calls');
  const { c } = useTheme();
  const online = useOnline();
  const query = useInfiniteQuery({
    queryKey: callKeys.history,
    queryFn: ({ pageParam }) => callsApi.history(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last?.nextCursor ?? null,
  });
  const [menu, setMenu] = useState<Call | null>(null);
  const [messageTo, setMessageTo] = useState<{ id: string; nickname: string } | null>(null);
  const [opened] = useState(() => Date.now());
  const calls = (query.data?.pages.flatMap((p) => p?.items ?? []) ?? []).filter((x) => x.status === 'ended');

  // Skeletons give way to a retry state after 10 seconds (PRD section 2).
  const slow = useSlow(query.isPending);

  const length = (sec: number) => (sec < 60 ? t('history.seconds', { count: Math.max(1, Math.round(sec)) }) : t('history.minutes', { count: Math.round(sec / 60) }));

  const toggleFave = async (call: Call) => {
    const peer = call.peer;
    if (!peer) return;
    const next = !call.peerIsFave;
    const apply = (value: boolean) => patchHistory((items) => items.map((x) => (x.peer?.id === peer.id ? { ...x, peerIsFave: value } : x)));
    apply(next);
    try {
      await (next ? callsApi.addFave(peer.id) : callsApi.removeFave(peer.id));
      toast(next ? t('call.faveAdded', { name: peer.nickname }) : t('history.faveRemoved', { name: peer.nickname }));
    } catch (e) {
      apply(!next);
      toast(errorMessage(e, t('common:error.generic')), 'error');
    }
  };

  const message = async (call: Call) => {
    const peer = call.peer;
    if (!peer) return;
    try {
      const profile = await callsApi.profile(peer.id);
      if (profile.relation?.conversationId) router.push(`/chat/${profile.relation.conversationId}`);
      else if (profile.relation?.canMessage !== false) setMessageTo({ id: peer.id, nickname: peer.nickname });
      else toast(t('message.notAllowed', { name: peer.nickname }));
    } catch (e) {
      toast(errorMessage(e, t('common:error.generic')), 'error');
    }
  };

  const remove = async (call: Call) => {
    setMenu(null);
    const before = queryClient.getQueryData<Pages>(callKeys.history);
    patchHistory((items) => items.filter((x) => x.id !== call.id));
    try {
      await callsApi.remove(call.id);
      toast(t('history.deleted'));
    } catch (e) {
      queryClient.setQueryData(callKeys.history, before);
      toast(errorMessage(e, t('common:error.generic')), 'error');
    }
  };

  const reportDays = useLimit('callReportDays', 30);
  const canReport = (call: Call) => !!call.peer && opened - Date.parse(call.endedAt ?? call.startedAt ?? '') < reportDays * 86_400_000;

  const row = ({ item }: { item: Call }) => {
    const peer = item.peer;
    const when = [dayLabel(item.endedAt ?? item.startedAt, i18n.language, t), length(item.durationSec)].filter(Boolean).join(' · ');
    const topic = item.topic?.text ?? t('history.noTopic');
    return (
      <SwipeRow actions={[{ key: 'delete', icon: 'trash', label: t('history.delete'), danger: true, disabled: !online, onPress: () => void remove(item) }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 8 }}>
          <Pressable
            onPress={peer ? () => router.push(`/user/${peer.id}`) : undefined}
            onLongPress={() => setMenu(item)}
            accessibilityRole="button"
            accessibilityLabel={`${peer?.nickname ?? t('common:unavailableUser')}, ${when}, ${topic}`}
            accessibilityHint={t('history.rowHint')}
            style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 80, paddingVertical: 10, opacity: pressed ? 0.7 : 1 })}>
            {peer ? (
              <Avatar name={peer.nickname} uri={avatarUri(peer)} size={44} />
            ) : (
              <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="user" size={22} color="ink3" />
              </View>
            )}
            <View style={{ flex: 1, gap: 1 }}>
              <Text weight="bold" color={peer ? 'ink' : 'ink3'} numberOfLines={1}>
                {peer?.nickname ?? t('common:unavailableUser')}
              </Text>
              <Text variant="caption" size={12.5} color="ink2" numberOfLines={1}>
                {when}
              </Text>
              <Text variant="caption" size={12.5} color="ink3" numberOfLines={1}>
                {topic}
              </Text>
            </View>
          </Pressable>
          {peer ? (
            <>
              <Pressable
                onPress={online ? () => void toggleFave(item) : undefined}
                accessibilityRole="button"
                accessibilityState={{ selected: item.peerIsFave, disabled: !online }}
                accessibilityLabel={item.peerIsFave ? t('history.unfaveA11y', { name: peer.nickname }) : t('history.faveA11y', { name: peer.nickname })}
                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: online ? 1 : 0.4 }}>
                <Icon name="heart" size={22} color={item.peerIsFave ? 'primary' : 'ink3'} filled={item.peerIsFave} />
              </Pressable>
              <IconButton icon="chat" size={22} label={t('history.messageA11y', { name: peer.nickname })} color={c.ink2} disabled={!online} onPress={() => void message(item)} />
            </>
          ) : null}
          <IconButton icon="more" size={22} label={t('history.moreA11y')} color={c.ink3} onPress={() => setMenu(item)} />
        </View>
      </SwipeRow>
    );
  };

  let body;
  if (query.isPending) body = slow ? <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void query.refetch()} /> : <SkeletonList count={7} height={64} />;
  else if (query.isError && calls.length === 0) body = <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void query.refetch()} />;
  else if (calls.length === 0) body = <EmptyState icon="phone" title={t('history.emptyTitle')} message={t('history.emptyMessage')} actionLabel={t('history.emptyAction')} onAction={() => router.replace('/')} />;
  else
    body = (
      <FlatList
        data={calls}
        keyExtractor={(x) => x.id}
        renderItem={row}
        ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: c.line, marginLeft: 78, marginRight: 20 }} />}
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
        }}
        onEndReachedThreshold={0.4}
        refreshControl={<RefreshControl refreshing={query.isRefetching && !query.isFetchingNextPage} onRefresh={() => void query.refetch()} tintColor={c.primary} colors={[c.primary]} />}
        ListFooterComponent={
          <Text variant="caption" color="ink2" align="center" style={{ paddingVertical: 20, paddingHorizontal: 16 }}>
            {t('history.kept')}
          </Text>
        }
      />
    );

  const menuPeer = menu?.peer ?? null;
  return (
    <Screen header={<TopBar title={t('history.title')} back />}>
      {body}
      <Sheet visible={!!menu} onClose={() => setMenu(null)} title={menuPeer?.nickname ?? t('common:unavailableUser')}>
        {menu ? (
          <ListGroup>
            {menuPeer ? (
              <ListRow
                icon="user"
                title={t('history.viewProfile')}
                onPress={() => {
                  setMenu(null);
                  router.push(`/user/${menuPeer.id}`);
                }}
              />
            ) : null}
            {menuPeer && canReport(menu) ? (
              <ListRow
                icon="flag"
                title={t('common:report')}
                danger
                onPress={() => {
                  setMenu(null);
                  useUI.getState().openReport({ type: 'call', id: menu.id, userId: menuPeer.id, nickname: menuPeer.nickname });
                }}
              />
            ) : null}
            {menuPeer ? (
              <ListRow
                icon="block"
                title={t('common:block')}
                danger
                onPress={() => {
                  setMenu(null);
                  useUI.getState().openBlock({ userId: menuPeer.id, nickname: menuPeer.nickname, onBlocked: () => void queryClient.invalidateQueries({ queryKey: callKeys.history }) });
                }}
              />
            ) : null}
            <ListRow icon="trash" title={t('history.delete')} danger chevron={false} disabled={!online} onPress={() => void remove(menu)} />
          </ListGroup>
        ) : null}
      </Sheet>
      <MessageRequestDialog user={messageTo} onClose={() => setMessageTo(null)} />
    </Screen>
  );
}
