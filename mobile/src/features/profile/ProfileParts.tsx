// Pieces shared by My profile (P1) and Other profile (P2).
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Share, View } from 'react-native';

import type { ClubBrief, Lang, UserBrief, UserProfile } from '@/api/models';
import { moneyApi } from '@/api/money';
import { profileApi } from '@/api/profile';
import { GiftArt, useGiftCatalogue } from '@/features/money/GiftArt';
import { useAuth } from '@/state/auth';
import { queryClient } from '@/state/query';
import { toast } from '@/state/ui';
import { shareUrl } from '@/lib/share';
import { avatarColors, border, useTheme } from '@/theme';
import { Button, Card, Chip, Cover, Dialog, EmptyState, Icon, SectionLabel, Skeleton, Tabs, Tag, Text } from '@/ui';

import { ProfileAvatar } from './ProfileAvatar';
import { ProfileTopicCard } from './ProfileTopicCard';
import { LoadMore, explain, fmtNum, go, langLabel, qk, showError, useMeta } from './shared';

const isHex = (v: string | null | undefined): v is string => !!v && /^#[0-9a-f]{6}$/i.test(v);

/** Background band, avatar, nickname, Plus badge and the line under the name. */
export function ProfileHero({ user, shape, color, title, lines, status, action }: { user: UserBrief; shape?: string | null; color?: string | null; /** Defaults to the nickname. */ title?: string; lines?: (string | null | undefined)[]; /** e.g. "Online" or "In a call". */ status?: { label: string; tone: 'good' | 'muted' } | null; action?: ReactNode }) {
  const { t } = useTranslation('profile');
  const { c } = useTheme();
  const [, fg] = avatarColors(user.nickname || '?');
  const sub = (lines ?? []).filter(Boolean).join(' · ');
  return (
    <View>
      {isHex(color) ? (
        <View style={{ height: 104, backgroundColor: color, overflow: 'hidden' }}>
          <View style={{ position: 'absolute', right: 28, top: 14, width: 44, height: 44, borderRadius: 22, backgroundColor: fg, opacity: 0.12 }} />
          <View style={{ position: 'absolute', left: 150, bottom: 10, width: 28, height: 28, borderRadius: 14, backgroundColor: fg, opacity: 0.1 }} />
        </View>
      ) : (
        <Cover seed={user.nickname} height={104} />
      )}
      <View style={{ paddingHorizontal: 16, marginTop: -44 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ borderRadius: 60, padding: 4, backgroundColor: c.bg }}>
            <ProfileAvatar name={user.nickname} avatar={user.avatar} shape={shape} size={88} online={user.online} />
          </View>
          {action}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
          <Text variant="title" style={{ flexShrink: 1 }} accessibilityRole="header">
            {title ?? user.nickname}
          </Text>
          {user.plus ? <Tag label={t('common:plus')} tone="gold" icon="crown" style={{ transform: [{ rotate: '-2deg' }] }} /> : null}
          {status ? <Tag label={status.label} tone={status.tone} /> : null}
        </View>
        {user.avatar.status === 'in_review' ? (
          <Text variant="caption" color="ink2" style={{ marginTop: 2 }}>
            {t('edit.avatarInReview')}
          </Text>
        ) : null}
        {sub ? (
          <Text variant="label" weight="regular" color="ink2" style={{ marginTop: 4 }}>
            {sub}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export type Stat = { label: string; value: string; star?: boolean; onPress?: () => void };

/** Rating · Calls · Faves. One card, not three. */
export function Stats({ items }: { items: Stat[] }) {
  const { c } = useTheme();
  return (
    <Card padding={0} style={{ flexDirection: 'row', marginHorizontal: 20 }}>
      {items.map((s, i) => {
        const body = (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              {s.star ? <Icon name="star" size={16} color={c.accent} filled strokeWidth={1} /> : null}
              <Text variant="heading" weight="black">
                {s.value}
              </Text>
            </View>
            <Text variant="caption" color="ink2">
              {s.label}
            </Text>
          </>
        );
        const box = { flex: 1, minHeight: 64, alignItems: 'center' as const, justifyContent: 'center' as const, paddingVertical: 10, borderLeftWidth: i ? border.hairline : 0, borderLeftColor: c.line };
        return s.onPress ? (
          <Pressable key={s.label} onPress={s.onPress} accessibilityRole="button" accessibilityLabel={`${s.label}: ${s.value}`} style={box}>
            {body}
          </Pressable>
        ) : (
          <View key={s.label} accessible accessibilityLabel={`${s.label}: ${s.value}`} style={box}>
            {body}
          </View>
        );
      })}
    </Card>
  );
}

/** Rating text: "New" until 5 ratings. */
export function useRatingStat(rating: number | null): Stat {
  const { t } = useTranslation('profile');
  return { label: t('stat.rating'), value: rating == null ? t('common:new') : rating.toFixed(1), star: rating != null };
}

export function LanguageChips({ languages }: { languages: Lang[] }) {
  const meta = useMeta();
  if (!languages.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {languages.map((l) => (
        <Chip key={l.code} label={langLabel(meta.data, l)} icon="globe" tone="muted" height={32} />
      ))}
    </View>
  );
}

export function ChipSection({ title, items, tone = 'default' }: { title?: string; items: string[]; tone?: 'default' | 'soft' | 'good' | 'muted' }) {
  if (!items.length) return null;
  return (
    <View>
      {title ? <SectionLabel>{title}</SectionLabel> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {items.map((label) => (
          <Chip key={label} label={label} tone={tone} height={32} />
        ))}
      </View>
    </View>
  );
}

/** Received gifts. On my own profile a gift can be hidden. */
export function GiftsReceived({ gifts, mine }: { gifts: UserProfile['gifts']; mine?: boolean }) {
  const { t } = useTranslation('profile');
  const catalogue = useGiftCatalogue(gifts.length > 0);
  const [hide, setHide] = useState<string | null>(null);
  const hideGift = useMutation({
    mutationFn: (giftId: string) => moneyApi.hideGift(giftId),
    onSuccess: () => {
      setHide(null);
      void queryClient.invalidateQueries({ queryKey: qk.me });
      toast(t('gifts.hidden'), 'success');
    },
    onError: (e) => {
      setHide(null);
      showError(e);
    },
  });
  if (!gifts.length) return null;
  const total = gifts.reduce((n, g) => n + g.count, 0);
  const byId = new Map((catalogue.data ?? []).map((g) => [g.id, g]));
  const hiding = hide ? byId.get(hide) : null;
  return (
    <View>
      <SectionLabel style={{ marginHorizontal: 26 }}>{t('gifts.title', { count: total })}</SectionLabel>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingHorizontal: 16 }}>
        {gifts.map((g) => {
          const gift = byId.get(g.giftId);
          const label = t('gifts.item', { gift: gift?.name ?? t('gifts.unknown'), count: g.count });
          const body = (
            <>
              <GiftArt gift={gift} size={52} />
              <Text variant="caption" weight="medium" numberOfLines={1} align="center">
                {gift?.name ?? t('gifts.unknown')}
              </Text>
              <Text variant="micro" color="ink2">
                × {fmtNum(g.count)}
              </Text>
            </>
          );
          const box = { width: 72, alignItems: 'center' as const, gap: 4 };
          return mine ? (
            <Pressable key={g.giftId} onPress={() => setHide(g.giftId)} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={t('gifts.hideHint')} style={box}>
              {body}
            </Pressable>
          ) : (
            <View key={g.giftId} accessible accessibilityLabel={label} style={box}>
              {body}
            </View>
          );
        })}
      </ScrollView>
      <Dialog
        visible={!!hide}
        onClose={() => setHide(null)}
        top={<GiftArt gift={hiding} size={64} />}
        title={t('gifts.hideTitle')}
        message={t('gifts.hideBody')}
        actions={
          <>
            <Button label={t('gifts.hide')} kind="outline" loading={hideGift.isPending} onPress={() => hide && hideGift.mutate(hide)} />
            <Button label={t('common:cancel')} kind="ghost" onPress={() => setHide(null)} />
          </>
        }
      />
    </View>
  );
}

function ClubRow({ club }: { club: ClubBrief }) {
  const { t } = useTranslation('profile');
  return (
    <Card onPress={() => go(`/club/${club.id}`)} padding={12} accessibilityLabel={`${club.name}, ${t('clubs.members', { count: club.memberCount })}${club.live ? `, ${t('clubs.live')}` : ''}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Cover seed={club.name} uri={club.coverUrl} width={48} height={48} radius={14} icon="users" />
      <View style={{ flex: 1, gap: 2 }}>
        <Text weight="bold" numberOfLines={1}>
          {club.name}
        </Text>
        <Text variant="caption" color="ink2">
          {t('clubs.members', { count: club.memberCount })}
        </Text>
      </View>
      {club.live ? <Tag label={t('clubs.live')} tone="good" /> : null}
      <Icon name="chev" size={18} color="ink3" />
    </Card>
  );
}

/** Tabs for Topics and Clubs under a profile. `userId` undefined = my own. */
export function TopicsAndClubs({ userId, ownerName }: { userId?: string; ownerName?: string }) {
  const { t } = useTranslation('profile');
  const clubsOn = useAuth((s) => (s.bootstrap?.config?.features as Record<string, boolean> | undefined)?.clubs !== false);
  const [tab, setTab] = useState<'topics' | 'clubs'>('topics');

  const topics = useInfiniteQuery({
    queryKey: userId ? qk.userTopics(userId) : qk.myTopics,
    queryFn: ({ pageParam }) => (userId ? profileApi.userTopics(userId, pageParam) : profileApi.myTopics(pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const clubs = useQuery({ queryKey: userId ? qk.userClubs(userId) : qk.myClubs, queryFn: () => (userId ? profileApi.userClubs(userId) : profileApi.myClubs()), enabled: clubsOn && tab === 'clubs' });

  const topicItems = topics.data?.pages.flatMap((p) => p.items) ?? [];
  const active = tab === 'topics' ? topics : clubs;

  return (
    <View>
      {clubsOn ? (
        <Tabs
          options={[
            { value: 'topics', label: t('tabs.topics') },
            { value: 'clubs', label: t('tabs.clubs') },
          ]}
          value={tab}
          onChange={setTab}
        />
      ) : (
        <SectionLabel style={{ marginHorizontal: 26 }}>{t('tabs.topics')}</SectionLabel>
      )}
      <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 12 }}>
        {active.isPending ? (
          <>
            <Skeleton height={96} radius={18} />
            <Skeleton height={96} radius={18} />
          </>
        ) : active.isError && !active.data ? (
          <EmptyState icon="warn" title={t('common:error.loadTitle')} message={explain(active.error)} actionLabel={t('common:retry')} onAction={() => void active.refetch()} style={{ flex: 0, paddingVertical: 20 }} />
        ) : tab === 'topics' ? (
          topicItems.length ? (
            <>
              {topicItems.map((topic) => (
                <ProfileTopicCard key={topic.id} topic={topic} />
              ))}
              <LoadMore visible={!!topics.hasNextPage} loading={topics.isFetchingNextPage} onPress={() => void topics.fetchNextPage()} />
            </>
          ) : userId ? (
            <EmptyState icon="chat" title={t('topics.emptyOther', { name: ownerName ?? '' })} style={{ flex: 0, paddingVertical: 20 }} />
          ) : (
            <EmptyState icon="chat" title={t('topics.emptyMine')} message={t('topics.emptyMineBody')} actionLabel={t('topics.post')} onAction={() => go('/topic/new')} style={{ flex: 0, paddingVertical: 20 }} />
          )
        ) : clubs.data?.items.length ? (
          clubs.data.items.map((club) => <ClubRow key={club.id} club={club} />)
        ) : userId ? (
          <EmptyState icon="users" title={t('clubs.emptyOther', { name: ownerName ?? '' })} style={{ flex: 0, paddingVertical: 20 }} />
        ) : (
          <EmptyState icon="users" title={t('clubs.emptyMine')} message={t('clubs.emptyMineBody')} actionLabel={t('clubs.find')} onAction={() => go('/(tabs)/clubs')} style={{ flex: 0, paddingVertical: 20 }} />
        )}
      </View>
    </View>
  );
}

/** Share a profile link through the system share sheet. */
export async function shareProfile(userId: string, text: string): Promise<void> {
  const url = shareUrl('u', userId);
  try {
    await Share.share({ message: `${text}\n${url}`, url });
  } catch {
    toast(url);
  }
}
