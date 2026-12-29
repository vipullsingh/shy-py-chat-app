// The topic card used by the feed (H1), search (H6), the promote preview (H5), profiles and clubs.
//   <TopicCard topic={topic} />                 opens H4 on press
//   <TopicCard topic={topic} compact />         shorter: 3 lines, no Talk button
import { router } from 'expo-router';
import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import type { Topic } from '@/api/models';
import { topicsApi } from '@/api/topics';
import { languageName, useMeta , useNames } from '@/features/onboarding/useMeta';
import { useOnline } from '@/lib/online';
import { useUI } from '@/state/ui';
import { border, useTheme } from '@/theme';
import { Button, Card, Icon, IconButton, ListRow, RatingText, Sheet, Tag, Text, type CardProps } from '@/ui';

import { patchTopic, removeTopic, removeTopicsBy } from './cache';
import { openTalk, shareTopic, showActionError, timeAgo } from './helpers';
import { UserAvatar } from './UserAvatar';

/** Card designs a promoted topic can use (H5). The key is what the API stores in `promoDesign`. */
export const PROMO_DESIGNS = ['classic', 'lychee', 'lime', 'peach'] as const;
export type PromoDesign = (typeof PROMO_DESIGNS)[number];
export const PROMO_TONE: Record<PromoDesign, NonNullable<CardProps['tone']>> = { classic: 'accent', lychee: 'soft', lime: 'good', peach: 'muted' };

/** Like or unlike with an instant update that is rolled back when the server says no. */
export async function toggleTopicLike(topic: Pick<Topic, 'id' | 'likedByMe' | 'likeCount'>) {
  const on = !topic.likedByMe;
  patchTopic(topic.id, { likedByMe: on, likeCount: Math.max(0, topic.likeCount + (on ? 1 : -1)) });
  try {
    const res = await topicsApi.like(topic.id, on);
    if (res) patchTopic(topic.id, res);
  } catch (e) {
    patchTopic(topic.id, { likedByMe: topic.likedByMe, likeCount: topic.likeCount });
    showActionError(e);
  }
}

/** The ⋯ menu: Hide, Share, then Report and Block as two separate actions. */
export function TopicMenu({ topic, visible, onClose, onHidden }: { topic: Topic; visible: boolean; onClose: () => void; onHidden?: () => void }) {
  const { t } = useTranslation('home');
  const online = useOnline();
  const hide = async () => {
    onClose();
    try {
      await topicsApi.hide(topic.id);
      removeTopic(topic.id);
      useUI.getState().toast(t('card.hidden'), 'success');
      onHidden?.();
    } catch (e) {
      showActionError(e);
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title={t('card.menuTitle')}>
      {!topic.mine ? <ListRow icon="eye" title={t('card.hide')} sub={t('card.hideSub')} chevron={false} disabled={!online} onPress={() => void hide()} /> : null}
      <ListRow
        icon="share"
        title={t('common:share')}
        chevron={false}
        onPress={() => {
          onClose();
          shareTopic(topic);
        }}
      />
      {!topic.mine ? (
        <>
          <ListRow
            icon="flag"
            title={t('card.report')}
            chevron={false}
            onPress={() => {
              onClose();
              useUI.getState().openReport({ type: 'topic', id: topic.id, userId: topic.author.id, nickname: topic.author.nickname });
            }}
          />
          <ListRow
            icon="block"
            danger
            title={t('card.block', { name: topic.author.nickname })}
            chevron={false}
            onPress={() => {
              onClose();
              useUI.getState().openBlock({
                userId: topic.author.id,
                nickname: topic.author.nickname,
                onBlocked: () => {
                  removeTopicsBy(topic.author.id);
                  onHidden?.();
                },
              });
            }}
          />
        </>
      ) : null}
    </Sheet>
  );
}

export type TopicCardProps = {
  topic: Topic;
  /** Defaults to opening the topic (H4). */
  onPress?: () => void;
  /** Shorter card for lists inside other screens. */
  compact?: boolean;
  /** Where a Talk request is sent from (default 'feed'). */
  source?: 'feed' | 'topic' | 'profile';
  /** Preview only: nothing on the card can be pressed (H5). */
  preview?: boolean;
};

export const TopicCard = memo(function TopicCard({ topic, onPress, compact, source = 'feed', preview }: TopicCardProps) {
  const { c } = useTheme();
  const { t } = useTranslation('home');
  const names = useNames();
  const meta = useMeta();
  const online = useOnline();
  const [menu, setMenu] = useState(false);
  const { author } = topic;

  const open = onPress ?? (() => router.push(`/topic/${topic.id}`));
  const details = [names.state(author.state), languageName(meta.data, topic.language), timeAgo(topic.createdAt)].filter(Boolean).join(' · ');
  const design = (PROMO_DESIGNS as readonly string[]).includes(topic.promoDesign ?? '') ? (topic.promoDesign as PromoDesign) : 'classic';
  const tone = topic.promoted ? PROMO_TONE[design] : 'default';
  const canTalk = topic.callsAllowed && !topic.mine && topic.status === 'active' && !compact;
  const label = [author.nickname, topic.promoted ? t('card.promoted') : null, topic.text, t('card.commentsA11y', { count: topic.commentCount }), t('card.likesA11y', { count: topic.likeCount })].filter(Boolean).join('. ');

  return (
    <>
      <Card tone={tone} padding={compact ? 14 : 16} onPress={preview ? undefined : open} onLongPress={preview ? undefined : () => setMenu(true)} accessibilityLabel={label} style={topic.promoted && tone !== 'accent' ? { borderWidth: border.hairline, borderColor: c.line } : undefined}>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pressable disabled={preview || topic.mine} onPress={() => router.push(`/user/${author.id}`)} hitSlop={4} accessibilityRole="button" accessibilityLabel={t('card.openProfile', { name: author.nickname })}>
            <UserAvatar user={author} size={40} />
          </Pressable>
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Text weight="bold" numberOfLines={1} style={{ flexShrink: 1 }}>
                {author.nickname}
              </Text>
              {author.plus ? <Tag label={t('common:plus')} tone="gold" icon="crown" /> : null}
              {topic.promoted ? <Tag label={t('card.promoted')} tone="accent" icon="megaphone" style={{ transform: [{ rotate: '-2deg' }] }} /> : null}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 4 }}>
              <RatingText value={author.rating} />
              <Text variant="caption" color="ink2">
                {` · ${details}`}
              </Text>
            </View>
          </View>
          {preview ? null : <IconButton icon="more" label={t('card.more')} color={c.ink2} size={22} onPress={() => setMenu(true)} style={{ marginTop: -10, marginRight: -10 }} />}
        </View>

        <Text numberOfLines={compact ? 3 : 5} style={{ marginTop: 10 }}>
          {topic.text}
        </Text>

        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10, minHeight: 36, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 56 }} accessible accessibilityLabel={t('card.commentsA11y', { count: topic.commentCount })}>
            <Icon name="chat" size={20} color={c.ink2} />
            <Text variant="label" weight="medium" color="ink2">
              {topic.commentCount}
            </Text>
          </View>
          <Pressable
            disabled={preview || !online}
            onPress={() => void toggleTopicLike(topic)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={topic.likedByMe ? t('card.unlike') : t('card.like')}
            accessibilityValue={{ text: t('card.likesA11y', { count: topic.likeCount }) }}
            accessibilityState={{ selected: topic.likedByMe }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 56, minHeight: 36 }}>
            <Icon name="heart" size={20} color={topic.likedByMe ? c.primary : c.ink2} filled={topic.likedByMe} />
            <Text variant="label" weight={topic.likedByMe ? 'bold' : 'medium'} color={topic.likedByMe ? 'primaryText' : 'ink2'}>
              {topic.likeCount}
            </Text>
          </Pressable>
          <View style={{ flex: 1 }} />
          {topic.status === 'closed' ? <Tag label={t('card.closed')} tone="muted" /> : null}
          {canTalk ? <Button label={t('card.talk')} icon="mic" height={36} disabled={!preview && !online} accessibilityLabel={t('card.talkTo', { name: author.nickname })} onPress={preview ? undefined : () => openTalk(author, topic, source)} /> : null}
        </View>
      </Card>
      {preview ? null : <TopicMenu topic={topic} visible={menu} onClose={() => setMenu(false)} />}
    </>
  );
});
