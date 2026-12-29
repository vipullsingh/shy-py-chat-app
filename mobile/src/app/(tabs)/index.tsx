// H1 Live Feed. Spec: docs/screens/H1.md. Design: design/screens/light/H1-*.svg
// Topics from people across India: For you / New / Faves, 20 at a time, pull to refresh. New
// topics appear by themselves at the top of the list; once the reader has scrolled down the list
// never moves and a "N new topics" pill appears instead.
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, RefreshControl, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import type { Topic } from '@/api/models';
import { topicsApi, type FeedTab } from '@/api/topics';
import { activeCount, toQuery, useFilters } from '@/features/home/filters';
import { useCoins, useIsPlusMember } from '@/features/home/helpers';
import { TopicCard } from '@/features/home/TopicCard';
import { useFeed } from '@/features/home/useFeed';
import { useSlow } from '@/features/home/useSlow';
import { UpdateGate } from '@/features/onboarding/UpdateGate';
import { useTabBarSpace } from '@/lib/layout';
import { useOnline } from '@/lib/online';
import { prefs } from '@/lib/storage';
import { useSocketEvent } from '@/realtime/socket';
import { useConfig } from '@/state/auth';
import { useBadges } from '@/state/badges';
import { useCall } from '@/state/call';
import { queryClient } from '@/state/query';
import { border, useTheme } from '@/theme';
import { CoinPill, EmptyState, ErrorRetry, Icon, IconButton, Logo, Screen, Segments, Skeleton, SkeletonList, Text } from '@/ui';

const COACH_KEY = 'shypy.coach.newTopic';
/** Scrolled less than this counts as "at the top": new topics may then slide in. */
const AT_TOP_PX = 24;

export default function H1Feed() {
  const tabSpace = useTabBarSpace();
  const { c } = useTheme();
  const { t } = useTranslation('home');
  const online = useOnline();
  const plus = useIsPlusMember();
  const coins = useCoins();
  const moneyOn = useConfig().features?.money !== false;
  const inCall = useCall((s) => !!s.current);
  const filters = useFilters((s) => s.filters);
  const resetFilters = useFilters((s) => s.reset);
  const filterCount = activeCount(filters, plus);

  const [tab, setTab] = useState<FeedTab>('foryou');
  const [since, setSince] = useState(() => new Date().toISOString());
  const [pulling, setPulling] = useState(false);
  const [coach, setCoach] = useState(false);
  const list = useRef<FlatList<Topic>>(null);

  const query = toQuery(filters, plus);
  const feed = useFeed(tab, query);
  const slow = useSlow(feed.isLoading);

  // "N new topics": the socket says when to look, a slow poll covers a dropped socket.
  const fresh = useQuery({
    queryKey: ['feed-new-count', since, tab, query],
    queryFn: () => topicsApi.newCount(since, tab, query),
    enabled: feed.isSuccess && tab !== 'faves',
    refetchInterval: 60_000,
    staleTime: 0,
  });
  useSocketEvent('topic.new', () => void queryClient.invalidateQueries({ queryKey: ['feed-new-count'] }));
  const newCount = tab === 'faves' ? 0 : (fresh.data?.count ?? 0);

  useEffect(() => {
    void prefs.get(COACH_KEY).then((seen) => {
      if (!seen) setCoach(true);
    });
  }, []);
  const dismissCoach = () => {
    setCoach(false);
    void prefs.set(COACH_KEY, '1');
  };

  const refresh = async (scrollUp = false, quiet = false) => {
    if (!quiet) setPulling(true);
    setSince(new Date().toISOString());
    useBadges.getState().set('home', null);
    if (scrollUp) list.current?.scrollToOffset({ offset: 0, animated: true });
    // Drop the extra pages so a refresh is one request, not one per loaded page.
    queryClient.setQueriesData<{ pages: unknown[]; pageParams: unknown[] }>({ queryKey: ['feed', tab] }, (d) => (d ? { pages: d.pages.slice(0, 1), pageParams: d.pageParams.slice(0, 1) } : d));
    await feed.refetch();
    setPulling(false);
  };

  // New topics show by themselves while the reader is at the top of the list (or it is empty).
  // Further down the list never moves under them: the pill offers the jump instead.
  const atTop = useRef(true);
  const [scrolled, setScrolled] = useState(false);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const top = e.nativeEvent.contentOffset.y <= AT_TOP_PX;
    if (top === atTop.current) return;
    atTop.current = top;
    setScrolled(!top);
  };
  const refreshQuietly = useEffectEvent(() => void refresh(false, true));
  useEffect(() => {
    if (newCount > 0 && !scrolled && online) refreshQuietly();
  }, [newCount, scrolled, online]);

  const changeTab = (next: FeedTab) => {
    setTab(next);
    setSince(new Date().toISOString());
    list.current?.scrollToOffset({ offset: 0, animated: false });
  };

  const newTopic = () => {
    if (coach) dismissCoach();
    router.push('/topic/new');
  };

  const header = (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingLeft: 20, paddingRight: 8 }}>
        <Logo size={30} />
        {/* The wordmark is brand art beside fixed-width chrome (two 44pt buttons and the coin
            pill), so it is capped and clipped to one line rather than pushed off the row. */}
        <View style={{ flex: 1, marginLeft: 8, justifyContent: 'center' }}>
          <Text variant="title" size={22} numberOfLines={1} maxFontSizeMultiplier={1.4} accessibilityRole="header">
            ShyPy
          </Text>
        </View>
        <IconButton icon="search" label={t('feed.search')} onPress={() => router.push('/search')} />
        <IconButton icon="filter" label={filterCount ? t('feed.filtersOn', { count: filterCount }) : t('feed.filters')} dot={filterCount > 0} onPress={() => router.push({ pathname: '/filters', params: { tab } })} />
        {moneyOn ? (
          <Pressable onPress={() => router.push('/coins')} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('feed.coins', { count: coins })} style={{ minHeight: 44, justifyContent: 'center', marginLeft: 2, marginRight: 8 }}>
            <CoinPill amount={coins} />
          </Pressable>
        ) : null}
      </View>
      <Segments
        style={{ marginHorizontal: 16, marginBottom: 8 }}
        value={tab}
        onChange={changeTab}
        options={[
          { value: 'foryou', label: t('feed.tabs.foryou') },
          { value: 'new', label: t('feed.tabs.new') },
          { value: 'faves', label: t('feed.tabs.faves') },
        ]}
      />
    </View>
  );

  let body;
  if (feed.isLoading && !slow) body = <SkeletonList count={4} height={168} />;
  else if ((feed.isError || slow) && !feed.topics.length) body = <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void feed.refetch()} />;
  else
    body = (
      <FlatList
        ref={list}
        data={feed.topics}
        keyExtractor={(topic) => topic.id}
        renderItem={({ item }) => <TopicCard topic={item} />}
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: tabSpace + 64, gap: 12, flexGrow: 1 }}
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={100}
        onEndReachedThreshold={0.6}
        onEndReached={() => {
          if (feed.hasNextPage && !feed.isFetchingNextPage && online) void feed.fetchNextPage();
        }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void refresh()} tintColor={c.primary} colors={[c.primary]} />}
        ListFooterComponent={
          feed.isFetchingNextPage ? (
            <Skeleton height={150} radius={22} />
          ) : feed.topics.length && !feed.hasNextPage ? (
            <Text variant="caption" color="ink3" align="center" style={{ paddingVertical: 8 }}>
              {t('feed.end')}
            </Text>
          ) : undefined
        }
        ListEmptyComponent={
          tab === 'faves' ? (
            <EmptyState icon="heart" title={t('feed.empty.favesTitle')} message={t('feed.empty.faves')} actionLabel={t('feed.empty.favesAction')} onAction={() => changeTab('foryou')} />
          ) : filterCount ? (
            <EmptyState icon="filter" title={t('feed.empty.filteredTitle')} message={t('feed.empty.filtered')} actionLabel={t('feed.empty.clearFilters')} onAction={resetFilters} />
          ) : (
            <EmptyState icon="chat" title={t('feed.empty.title')} message={t('feed.empty.body')} actionLabel={t('feed.newTopic')} onAction={newTopic} />
          )
        }
      />
    );

  return (
    <Screen edges={['top']} header={header} keyboard={false}>
      {body}

      {newCount > 0 && scrolled ? (
        <Pressable
          onPress={() => void refresh(true)}
          accessibilityRole="button"
          accessibilityLabel={t('feed.newTopics', { count: newCount })}
          accessibilityHint={t('feed.newTopicsHint')}
          style={{ position: 'absolute', top: 8, alignSelf: 'center', minHeight: 40, paddingHorizontal: 16, borderRadius: 20, backgroundColor: c.ink, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon name="sparkle" size={16} color={c.bg} />
          <Text variant="label" weight="bold" style={{ color: c.bg }}>
            {t('feed.newTopics', { count: newCount })}
          </Text>
        </Pressable>
      ) : null}

      <View pointerEvents="box-none" style={{ position: 'absolute', right: 16, bottom: tabSpace + 8 + (inCall ? 68 : 0), alignItems: 'flex-end', gap: 10 }}>
        {coach ? (
          <Pressable onPress={dismissCoach} accessibilityRole="button" accessibilityLabel={`${t('feed.coach.title')}. ${t('feed.coach.body')}`} accessibilityHint={t('feed.coach.dismiss')} style={{ maxWidth: 260, padding: 14, borderRadius: 18, borderBottomRightRadius: 4, backgroundColor: c.ink, gap: 2 }}>
            <Text weight="bold" style={{ color: c.bg }}>
              {t('feed.coach.title')}
            </Text>
            <Text variant="label" weight="regular" style={{ color: c.bg }}>
              {t('feed.coach.body')}
            </Text>
            <Text variant="label" weight="bold" style={{ color: c.bg, textDecorationLine: 'underline', marginTop: 4 }}>
              {t('feed.coach.dismiss')}
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={newTopic}
          accessibilityRole="button"
          accessibilityLabel={t('feed.newTopic')}
          style={({ pressed }) => ({ minHeight: 56, paddingHorizontal: 18, borderRadius: 28, backgroundColor: c.primary, borderWidth: border.thin, borderColor: c.shadow, boxShadow: `0px 4px 0px ${c.shadow}`, flexDirection: 'row', alignItems: 'center', gap: 8, transform: [{ translateY: pressed ? 2 : 0 }] })}>
          <Icon name="plus" size={24} color={c.primaryInk} strokeWidth={2.6} />
          <Text weight="bold" style={{ color: c.primaryInk }}>
            {t('feed.newTopic')}
          </Text>
        </Pressable>
      </View>
      <UpdateGate />
    </Screen>
  );
}
