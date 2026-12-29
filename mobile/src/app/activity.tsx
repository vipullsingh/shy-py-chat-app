// M3 Activity. Spec: docs/screens/M3.md. Design: design/screens/light/M3-*.svg
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, RefreshControl, ScrollView, SectionList, View } from 'react-native';

import { activityApi } from '@/api/activity';
import type { Activity } from '@/api/models';
import { flat, markActivityRead, useActivity, useActivityRealtime } from '@/features/chats/data';
import { showError } from '@/features/chats/errors';
import { avatarUri, daysAgo, shortAgo, useSlow } from '@/features/chats/format';
import { ReceivedGiftSheet } from '@/features/money';
import { useOnline } from '@/lib/online';
import { useTheme } from '@/theme';
import { Avatar, Chip, EmptyState, ErrorRetry, Icon, Screen, SectionLabel, SkeletonList, Text, TopBar, type IconName } from '@/ui';

type Filter = 'all' | 'comments' | 'likes' | 'faves' | 'gifts' | 'clubs';
const FILTERS: Record<Filter, readonly Activity['kind'][] | null> = {
  all: null,
  comments: ['comment', 'reply'],
  likes: ['like'],
  faves: ['fave'],
  gifts: ['gift'],
  clubs: ['club_invite', 'club_role', 'room_live'],
};
const FILTER_ORDER: Filter[] = ['all', 'comments', 'likes', 'faves', 'gifts', 'clubs'];

const ICONS: Record<Activity['kind'], { icon: IconName; tone: 'primary' | 'accent' | 'good' }> = {
  comment: { icon: 'chat', tone: 'primary' },
  reply: { icon: 'reply', tone: 'primary' },
  like: { icon: 'heart', tone: 'primary' },
  fave: { icon: 'star', tone: 'primary' },
  gift: { icon: 'gift', tone: 'accent' },
  club_invite: { icon: 'users', tone: 'primary' },
  club_role: { icon: 'crown', tone: 'primary' },
  room_live: { icon: 'speaker', tone: 'good' },
  moderation: { icon: 'shield', tone: 'accent' },
  report_update: { icon: 'shield', tone: 'accent' },
  account: { icon: 'download', tone: 'good' },
};
/** Kinds where the first person's avatar tells more than an icon. */
const WITH_AVATAR: Activity['kind'][] = ['comment', 'reply', 'fave'];

function open(a: Activity) {
  const target = a.target;
  if (!target) return;
  switch (target.type) {
    case 'topic':
      return router.push(`/topic/${target.id}`);
    case 'user':
      return router.push(`/user/${target.id}`);
    case 'club':
      return router.push(`/club/${target.id}`);
    case 'room':
      return router.push(`/room/${target.id}`);
    case 'restriction':
      return router.push('/restricted');
    case 'coins':
      return router.push('/coins');
    case 'export':
    case 'account':
      return router.push('/settings/account');
    case 'ticket':
      return router.push('/settings/tickets');
    case 'rules':
      return router.push({ pathname: '/settings/legal', params: { doc: 'rules' } });
    case 'clubs':
      return router.push('/(tabs)/clubs');
  }
}

function Row({ item, onPress }: { item: Activity; onPress: () => void }) {
  const { c } = useTheme();
  const { t } = useTranslation('chats');
  const notice = item.kind === 'moderation' || item.kind === 'report_update';
  const look = ICONS[item.kind] ?? ICONS.comment;
  const actor = item.actors?.[0];
  const disc = notice ? { bg: c.surface, fg: c.accentInk } : look.tone === 'accent' ? { bg: c.accentSoft, fg: c.accentInk } : look.tone === 'good' ? { bg: c.goodSoft, fg: c.goodInk } : { bg: c.primarySoft, fg: c.primaryText };
  const time = shortAgo(item.createdAt);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[item.read ? '' : t('activity.unread'), item.text, time].filter(Boolean).join(', ')}
      accessibilityHint={item.sticky && !item.read ? t('activity.stickyHint') : undefined}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, marginHorizontal: 12, marginVertical: 2, paddingHorizontal: 8, paddingVertical: 8, borderRadius: 16, backgroundColor: notice ? c.accentSoft : pressed ? c.surface2 : 'transparent' })}>
      {actor && WITH_AVATAR.includes(item.kind) ? (
        <Avatar name={actor.nickname} uri={avatarUri(actor)} size={40} />
      ) : (
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: disc.bg, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={look.icon} size={20} color={disc.fg} />
        </View>
      )}
      <Text size={13.5} weight={item.read ? 'regular' : 'semibold'} numberOfLines={3} style={{ flex: 1, lineHeight: 19, color: notice ? c.accentInk : c.ink }}>
        {item.text}
      </Text>
      <View style={{ alignItems: 'flex-end', gap: 6, minWidth: 34 }}>
        <Text variant="caption" style={{ color: notice ? c.accentInk : c.ink3 }}>
          {time}
        </Text>
        {item.read ? <View style={{ height: 9 }} /> : <View style={{ width: 9, height: 9, borderRadius: 4.5, backgroundColor: notice ? c.accentInk : c.primary }} />}
      </View>
    </Pressable>
  );
}

export default function M3Activity() {
  const { c } = useTheme();
  const { t } = useTranslation('chats');
  const online = useOnline();
  const [filter, setFilter] = useState<Filter>('all');
  const [giftId, setGiftId] = useState<string | null>(null);
  const q = useActivity('');
  useActivityRealtime();
  const all = useMemo(() => flat(q.data), [q.data]);
  const slow = useSlow(q.isLoading);

  const shown = useMemo(() => {
    const kinds = FILTERS[filter];
    return kinds ? all.filter((a) => kinds.includes(a.kind)) : all;
  }, [all, filter]);
  // Filtering happens on the device, so keep loading while a filter has little to show.
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = q;
  useEffect(() => {
    if (filter !== 'all' && shown.length < 12 && hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [filter, shown.length, hasNextPage, isFetchingNextPage, fetchNextPage]);

  const sections = useMemo(() => {
    const groups: { key: 'today' | 'week' | 'earlier'; data: Activity[] }[] = [
      { key: 'today', data: [] },
      { key: 'week', data: [] },
      { key: 'earlier', data: [] },
    ];
    for (const a of shown) {
      const n = daysAgo(a.createdAt);
      groups[n <= 0 ? 0 : n < 7 ? 1 : 2].data.push(a);
    }
    return groups.filter((g) => g.data.length > 0);
  }, [shown]);

  const anyUnread = all.some((a) => !a.read);
  const markAll = () => {
    markActivityRead('all');
    activityApi.read().catch((e) => {
      showError(e);
      void q.refetch();
    });
  };
  const press = (a: Activity) => {
    if (!a.read) {
      markActivityRead([a.id]);
      activityApi.read([a.id]).catch(() => {});
    }
    if (a.target?.type === 'gift') setGiftId(a.target.id);
    else open(a);
  };

  const header = (
    <>
      <TopBar title={t('activity.title')} back right={[{ text: t('activity.markAll'), onPress: markAll, disabled: !anyUnread || !online }]} />
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 8, paddingVertical: 6 }}>
          {FILTER_ORDER.map((f) => (
            <Chip key={f} label={t(`activity.filter.${f}`)} active={filter === f} onPress={() => setFilter(f)} />
          ))}
        </ScrollView>
      </View>
    </>
  );

  let body;
  if (q.isLoading && !slow) body = <SkeletonList count={7} height={56} />;
  else if (q.isError || slow) body = <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void q.refetch()} />;
  else if (sections.length === 0)
    body =
      filter === 'all' ? (
        <EmptyState icon="bell" title={t('activity.emptyTitle')} message={t('activity.empty')} actionLabel={t('activity.emptyAction')} onAction={() => router.push('/topic/new')} />
      ) : (
        <EmptyState icon="filter" title={t('activity.filterEmptyTitle')} message={t('activity.filterEmpty')} actionLabel={t('activity.showAll')} onAction={() => setFilter('all')} />
      );
  else
    body = (
      <SectionList
        sections={sections}
        keyExtractor={(a) => a.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => void q.refetch()} tintColor={c.primary} colors={[c.primary]} />}
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
        }}
        renderSectionHeader={({ section }) => <SectionLabel style={{ marginHorizontal: 20, marginTop: 18, marginBottom: 6 }}>{t(`activity.group.${section.key}`)}</SectionLabel>}
        renderItem={({ item }) => <Row item={item} onPress={() => press(item)} />}
        ListFooterComponent={
          isFetchingNextPage ? (
            <SkeletonList count={2} height={48} />
          ) : !hasNextPage ? (
            <Text variant="caption" color="ink3" align="center" style={{ marginTop: 20, paddingHorizontal: 32 }}>
              {t('activity.kept')}
            </Text>
          ) : undefined
        }
      />
    );

  return (
    <Screen header={header}>
      {body}
      <ReceivedGiftSheet id={giftId} onClose={() => setGiftId(null)} />
    </Screen>
  );
}
