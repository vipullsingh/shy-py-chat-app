// H6 Search. Spec: docs/screens/H6.md. Design: design/screens/light/H6-*.svg
// Recent searches and trending topics first; results in three tabs once two characters are typed
// (300 ms after the last key). No results offers to post the query as a topic.
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, ScrollView, TextInput, View } from 'react-native';

import type { ClubBrief, Topic, UserBrief } from '@/api/models';
import { searchApi, type SearchType } from '@/api/search';
import { mediaUrl, noOutline } from '@/features/home/helpers';
import { TopicCard } from '@/features/home/TopicCard';
import { UserAvatar } from '@/features/home/UserAvatar';
import { useSlow } from '@/features/home/useSlow';
import { useOnline } from '@/lib/online';
import { useConfig, useLimit } from '@/state/auth';
import { border, fontFamily, useTheme } from '@/theme';
import { Chip, Cover, EmptyState, ErrorRetry, Icon, IconButton, RatingText, Screen, SectionLabel, Skeleton, SkeletonList, Tabs, Tag, Text } from '@/ui';
import { useNames } from '@/features/onboarding/useMeta';


function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

function PersonRow({ user }: { user: UserBrief }) {
  const { c } = useTheme();
  const { t } = useTranslation('home');
  const names = useNames();
  const status = user.inCall ? t('search.inCall') : user.available ? t('search.available') : null;
  return (
    <Pressable onPress={() => router.push(`/user/${user.id}`)} accessibilityRole="button" accessibilityLabel={[user.nickname, names.state(user.state), status].filter(Boolean).join(', ')} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 4, opacity: pressed ? 0.7 : 1 })}>
      <UserAvatar user={user} size={48} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text weight="bold" numberOfLines={1} style={{ flexShrink: 1 }}>
            {user.nickname}
          </Text>
          {user.plus ? <Tag label={t('common:plus')} tone="gold" icon="crown" /> : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 4 }}>
          <RatingText value={user.rating} />
          {user.state ? (
            <Text variant="caption" color="ink2">
              {` · ${names.state(user.state)}`}
            </Text>
          ) : null}
        </View>
      </View>
      {status ? <Tag label={status} tone={user.inCall ? 'muted' : 'good'} icon={user.inCall ? 'phone' : 'bolt'} style={{ alignSelf: 'center' }} /> : null}
      <Icon name="chev" size={18} color={c.ink3} />
    </Pressable>
  );
}

function ClubRow({ club }: { club: ClubBrief }) {
  const { c } = useTheme();
  const { t } = useTranslation('home');
  return (
    <Pressable onPress={() => router.push(`/club/${club.id}`)} accessibilityRole="button" accessibilityLabel={[club.name, t('search.members', { count: club.memberCount }), club.live ? t('search.live') : null].filter(Boolean).join(', ')} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, paddingHorizontal: 4, opacity: pressed ? 0.7 : 1 })}>
      <Cover seed={club.name} uri={mediaUrl(club.coverUrl)} width={52} height={52} radius={16} icon="users" />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text weight="bold" numberOfLines={1} style={{ flexShrink: 1 }}>
            {club.name}
          </Text>
          {club.live ? <Tag label={t('search.live')} tone="good" icon="mic" /> : null}
        </View>
        <Text variant="caption" color="ink2" numberOfLines={1}>
          {t('search.members', { count: club.memberCount })}
          {club.description ? ` · ${club.description}` : ''}
        </Text>
      </View>
      <Icon name="chev" size={18} color={c.ink3} />
    </Pressable>
  );
}

export default function H6Search() {
  const { c, radius } = useTheme();
  const { t } = useTranslation('home');
  const online = useOnline();
  const clubsOn = useConfig().features?.clubs !== false;
  const [text, setText] = useState('');
  const [type, setType] = useState<SearchType>('topics');
  const minChars = useLimit('searchMinChars', 2);
  const q = useDebounced(text.trim(), useLimit('searchDelayMs', 300));
  const searching = q.length >= minChars && text.trim().length >= minChars;

  const suggest = useQuery({ queryKey: ['search-suggest'], queryFn: searchApi.suggest, staleTime: 60_000 });
  const results = useInfiniteQuery({
    queryKey: ['search', type, q],
    queryFn: ({ pageParam, signal }) => searchApi.search(q, type, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: searching,
  });
  const slow = useSlow(results.isLoading);
  const items = (results.data?.pages ?? []).flatMap((p) => p.items as (Topic | UserBrief | ClubBrief)[]);
  const postAsTopic = () => router.push({ pathname: '/topic/new', params: { text: text.trim() } });

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingLeft: 4, paddingRight: 16, gap: 2 }}>
      <IconButton icon="back" label={t('common:back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} />
      <View style={{ flex: 1, minHeight: 44, borderRadius: radius.field, backgroundColor: c.surface, borderWidth: border.hairline, borderColor: c.line, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8 }}>
        <Icon name="search" size={20} color={c.ink3} />
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={t('search.placeholder')}
          placeholderTextColor={c.ink3}
          selectionColor={c.primary}
          accessibilityLabel={t('search.placeholder')}
          autoFocus
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          maxLength={80}
          maxFontSizeMultiplier={2}
          style={[{ flex: 1, color: c.ink, fontFamily: fontFamily.regular, fontSize: 15, minHeight: 42, paddingVertical: 0 }, noOutline]}
        />
        {text ? (
          <Pressable onPress={() => setText('')} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('search.clear')}>
            <Icon name="close" size={18} color={c.ink3} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );

  // ---------- before a search: recent and trending ----------
  if (!searching) {
    const recent = suggest.data?.recent ?? [];
    const trending = suggest.data?.trending ?? [];
    return (
      <Screen header={header}>
        {suggest.isLoading ? (
          <View style={{ padding: 20, gap: 12 }}>
            <Skeleton width={140} height={12} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {[110, 96, 84, 70, 100].map((w, i) => (
                <Skeleton key={i} width={w} height={34} radius={17} />
              ))}
            </View>
            <Skeleton width={140} height={12} style={{ marginTop: 12 }} />
            <Skeleton height={44} radius={12} />
            <Skeleton height={44} radius={12} />
          </View>
        ) : suggest.isError && !suggest.data ? (
          <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void suggest.refetch()} />
        ) : !recent.length && !trending.length ? (
          <EmptyState icon="search" title={t('search.startTitle')} message={t('search.start')} />
        ) : (
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 24 }} showsVerticalScrollIndicator={false}>
            {text.trim().length === 1 ? (
              <Text variant="label" weight="regular" color="ink2">
                {t('search.keepTyping')}
              </Text>
            ) : null}
            {trending.length ? (
              <View>
                <SectionLabel style={{ marginHorizontal: 0 }}>{t('search.trending')}</SectionLabel>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {trending.map((term) => (
                    <Chip key={term} label={term} icon="bolt" onPress={() => setText(term)} />
                  ))}
                </View>
              </View>
            ) : null}
            {recent.length ? (
              <View>
                <SectionLabel style={{ marginHorizontal: 0 }}>{t('search.recent')}</SectionLabel>
                {recent.map((term) => (
                  <Pressable key={term} onPress={() => setText(term)} accessibilityRole="button" accessibilityLabel={t('search.searchFor', { q: term })} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <Icon name="clock" size={18} color={c.ink3} />
                    <Text style={{ flex: 1 }} numberOfLines={1}>
                      {term}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </ScrollView>
        )}
      </Screen>
    );
  }

  // ---------- results ----------
  const tabs = [
    { value: 'topics' as const, label: t('search.tabs.topics') },
    { value: 'people' as const, label: t('search.tabs.people') },
    ...(clubsOn ? [{ value: 'clubs' as const, label: t('search.tabs.clubs') }] : []),
  ];
  return (
    <Screen header={header} keyboard={false}>
      <Tabs options={tabs} value={type} onChange={setType} />
      {!online && !items.length ? (
        <ErrorRetry title={t('common:offline')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void results.refetch()} />
      ) : (results.isLoading || q !== text.trim()) && !slow ? (
        <SkeletonList count={type === 'topics' ? 3 : 6} height={type === 'topics' ? 150 : 60} />
      ) : results.isError || slow ? (
        <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void results.refetch()} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ padding: 16, gap: type === 'topics' ? 12 : 4, flexGrow: 1 }}
          renderItem={({ item }) => (type === 'topics' ? <TopicCard topic={item as Topic} /> : type === 'people' ? <PersonRow user={item as UserBrief} /> : <ClubRow club={item as ClubBrief} />)}
          onEndReachedThreshold={0.6}
          onEndReached={() => {
            if (results.hasNextPage && !results.isFetchingNextPage && online) void results.fetchNextPage();
          }}
          ListFooterComponent={results.isFetchingNextPage ? <Skeleton height={60} radius={16} /> : undefined}
          ListEmptyComponent={<EmptyState icon="search" title={t('search.noResultsTitle', { q })} message={t(`search.noResults.${type}`)} actionLabel={t('search.postAsTopic')} onAction={postAsTopic} />}
        />
      )}
    </Screen>
  );
}
