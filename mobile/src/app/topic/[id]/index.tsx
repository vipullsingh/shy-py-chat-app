// H4 Topic. Spec: docs/screens/H4.md. Design: design/screens/light/H4-*.svg
// The full topic, the Talk button, then comments with one level of replies. New comments arrive
// live over the socket. The author gets the controls for calls, comments, promotion and deletion.
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, RefreshControl, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError } from '@/api/client';
import type { Comment, Topic } from '@/api/models';
import { topicsApi } from '@/api/topics';
import { patchTopic, removeTopic } from '@/features/home/cache';
import { clockTime, noOutline, openTalk, shareTopic, showActionError, timeAgo, useMyId } from '@/features/home/helpers';
import { toggleTopicLike, TopicMenu } from '@/features/home/TopicCard';
import { addComment, patchComment, removeComment, useComments } from '@/features/home/useComments';
import { UserAvatar } from '@/features/home/UserAvatar';
import { useSlow } from '@/features/home/useSlow';
import { languageName, useMeta , useNames } from '@/features/onboarding/useMeta';
import { useOnline } from '@/lib/online';
import { useConfig, useLimit } from '@/state/auth';
import { queryClient } from '@/state/query';
import { useUI } from '@/state/ui';
import { border, fontFamily, useTheme } from '@/theme';
import { Button, Dialog, EmptyState, ErrorRetry, Icon, IconButton, ListGroup, ListRow, RatingText, Screen, SectionLabel, Sheet, Skeleton, SkeletonList, Tag, Text, TopBar } from '@/ui';

function CommentRow({ comment, topic, reply, onReply, onMenu }: { comment: Comment; topic: Topic; reply?: boolean; onReply: (c: Comment) => void; onMenu: (c: Comment) => void }) {
  const { c } = useTheme();
  const { t } = useTranslation('home');
  const online = useOnline();
  const removed = comment.text === null || !comment.author;
  const author = comment.author;

  const like = async () => {
    const on = !comment.likedByMe;
    patchComment(topic.id, comment.id, { likedByMe: on, likeCount: Math.max(0, comment.likeCount + (on ? 1 : -1)) });
    try {
      const res = await topicsApi.likeComment(comment.id, on);
      if (res) patchComment(topic.id, comment.id, res);
    } catch (e) {
      patchComment(topic.id, comment.id, { likedByMe: comment.likedByMe, likeCount: comment.likeCount });
      showActionError(e);
    }
  };

  if (removed || !author)
    return (
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', minHeight: 40 }}>
        <View style={{ width: reply ? 28 : 36, height: reply ? 28 : 36, borderRadius: 18, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="trash" size={16} color={c.ink3} />
        </View>
        <Text color="ink3" style={{ fontStyle: 'italic' }}>
          {t('topic.commentRemoved')}
        </Text>
      </View>
    );

  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <Pressable onPress={() => router.push(`/user/${author.id}`)} accessibilityRole="button" accessibilityLabel={t('card.openProfile', { name: author.nickname })} hitSlop={4}>
        <UserAvatar user={author} size={reply ? 28 : 36} online={false} />
      </Pressable>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Text variant="label" weight="bold" size={14} style={{ flexShrink: 1 }} numberOfLines={1}>
            {author.nickname}
          </Text>
          {author.id === topic.author.id ? <Tag label={t('topic.author')} tone="soft" /> : null}
          <Text variant="caption" color="ink3">
            {timeAgo(comment.createdAt)}
          </Text>
        </View>
        <Text style={{ marginTop: 2 }}>{comment.text}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 36 }}>
          {topic.commentsAllowed && topic.status === 'active' ? (
            <Pressable onPress={() => onReply(comment)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('topic.replyTo', { name: author.nickname })} style={{ minHeight: 36, justifyContent: 'center' }}>
              <Text variant="label" color="ink2">
                {t('topic.reply')}
              </Text>
            </Pressable>
          ) : null}
          <Pressable disabled={!online} onPress={() => void like()} hitSlop={10} accessibilityRole="button" accessibilityLabel={comment.likedByMe ? t('card.unlike') : t('card.like')} accessibilityValue={{ text: t('card.likesA11y', { count: comment.likeCount }) }} accessibilityState={{ selected: comment.likedByMe }} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 36 }}>
            <Icon name="heart" size={16} color={comment.likedByMe ? c.primary : c.ink3} filled={comment.likedByMe} />
            <Text variant="label" weight={comment.likedByMe ? 'bold' : 'medium'} color={comment.likedByMe ? 'primaryText' : 'ink2'}>
              {comment.likeCount}
            </Text>
          </Pressable>
          <View style={{ flex: 1 }} />
          <IconButton icon="more" size={18} color={c.ink3} label={t('topic.commentMore', { name: author.nickname })} onPress={() => onMenu(comment)} style={{ marginVertical: -4, marginRight: -8 }} />
        </View>
      </View>
    </View>
  );
}

export default function H4Topic() {
  const { c, radius } = useTheme();
  const { t } = useTranslation('home');
  const names = useNames();
  const insets = useSafeAreaInsets();
  const online = useOnline();
  const meta = useMeta();
  const myId = useMyId();
  const config = useConfig();
  const commentMax = useLimit('commentMax', 500);
  const moneyOn = config.features?.money !== false;
  const { id = '' } = useLocalSearchParams<{ id: string }>();

  const topicQ = useQuery({ queryKey: ['topic', id], queryFn: () => topicsApi.get(id), enabled: !!id });
  const topic = topicQ.data;
  const gone = (topicQ.error instanceof ApiError && (topicQ.error.status === 404 || topicQ.error.code === 'blocked')) || topic?.status === 'deleted';
  const comments = useComments(id, !!topic && !gone);
  const slow = useSlow(topicQ.isLoading);

  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [sending, setSending] = useState(false);
  const [menu, setMenu] = useState(false);
  const [commentMenu, setCommentMenu] = useState<Comment | null>(null);
  const [confirm, setConfirm] = useState<'delete' | null>(null);
  const [working, setWorking] = useState(false);
  const [pulling, setPulling] = useState(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));
  const refresh = async () => {
    setPulling(true);
    await Promise.all([topicQ.refetch(), comments.refetch()]);
    setPulling(false);
  };

  const startReply = (comment: Comment) => {
    // One level of replies: answering a reply goes under its parent.
    setReplyTo(comment);
    input.current?.focus();
  };

  const send = async () => {
    const body = text.trim();
    if (!topic || !body || sending) return;
    setSending(true);
    try {
      const created = await topicsApi.addComment(topic.id, body, replyTo ? (replyTo.parentId ?? replyTo.id) : null);
      addComment(created);
      setText('');
      setReplyTo(null);
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'comments_off' || e.code === 'topic_closed')) {
        void topicQ.refetch();
        useUI.getState().toast(e.code === 'comments_off' ? t('topic.commentsOff') : t('topic.closedNote'), 'info');
      } else showActionError(e, t('topic.commentFailed'));
    } finally {
      setSending(false);
    }
  };

  const deleteComment = async (comment: Comment) => {
    setCommentMenu(null);
    try {
      await topicsApi.removeComment(comment.id);
      removeComment(comment.topicId, comment.id);
    } catch (e) {
      showActionError(e);
    }
  };

  const update = async (patch: { callsAllowed?: boolean; commentsAllowed?: boolean; status?: 'closed' }) => {
    if (!topic || working) return;
    const before = { callsAllowed: topic.callsAllowed, commentsAllowed: topic.commentsAllowed, status: topic.status };
    patchTopic(topic.id, patch);
    setWorking(true);
    try {
      patchTopic(topic.id, await topicsApi.update(topic.id, patch));
    } catch (e) {
      patchTopic(topic.id, before);
      showActionError(e);
    } finally {
      setWorking(false);
      setConfirm(null);
    }
  };

  const remove = async () => {
    if (!topic || working) return;
    setWorking(true);
    try {
      await topicsApi.remove(topic.id);
      removeTopic(topic.id);
      queryClient.removeQueries({ queryKey: ['topic', topic.id] });
      void queryClient.invalidateQueries({ queryKey: ['me-topics'] });
      useUI.getState().toast(t('topic.deleted'), 'success');
      setConfirm(null);
      back();
    } catch (e) {
      showActionError(e);
      setConfirm(null);
    } finally {
      setWorking(false);
    }
  };

  // ---------- states without a topic ----------
  if (gone)
    return (
      <Screen header={<TopBar back title={t('topic.title')} />}>
        <EmptyState icon="chat" title={t('topic.goneTitle')} message={t('topic.gone')} actionLabel={t('topic.backToFeed')} onAction={() => router.replace('/(tabs)')} />
      </Screen>
    );
  if (!topic)
    return (
      <Screen header={<TopBar back title={t('topic.title')} />}>
        {topicQ.isError || slow ? (
          <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void topicQ.refetch()} />
        ) : (
          <View style={{ padding: 20, gap: 14 }}>
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <Skeleton width={48} height={48} radius={24} />
              <View style={{ flex: 1, gap: 8 }}>
                <Skeleton width="50%" />
                <Skeleton width="70%" height={12} />
              </View>
            </View>
            <Skeleton height={18} />
            <Skeleton height={18} width="85%" />
            <Skeleton height={52} radius={26} />
            <SkeletonList count={3} height={64} style={{ padding: 0 }} />
          </View>
        )}
      </Screen>
    );

  const { author } = topic;
  const active = topic.status === 'active';
  const canComment = active && topic.commentsAllowed;
  const details = [names.state(author.state), languageName(meta.data, topic.language), timeAgo(topic.createdAt)].filter(Boolean).join(' · ');

  const head = (
    <View style={{ gap: 14, paddingBottom: 6 }}>
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
        <Pressable disabled={topic.mine} onPress={() => router.push(`/user/${author.id}`)} accessibilityRole="button" accessibilityLabel={t('card.openProfile', { name: author.nickname })}>
          <UserAvatar user={author} size={48} />
        </Pressable>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Text variant="heading" size={16} numberOfLines={1} style={{ flexShrink: 1 }}>
              {author.nickname}
            </Text>
            {author.plus ? <Tag label={t('common:plus')} tone="gold" icon="crown" /> : null}
            {topic.promoted ? <Tag label={t('card.promoted')} tone="accent" icon="megaphone" /> : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 4 }}>
            <RatingText value={author.rating} />
            <Text variant="caption" color="ink2">{` · ${details}`}</Text>
          </View>
        </View>
      </View>

      <Text size={17} selectable>
        {topic.text}
      </Text>

      {topic.status === 'held' ? (
        <View style={{ flexDirection: 'row', gap: 10, padding: 12, borderRadius: 16, backgroundColor: c.accentSoft }}>
          <Icon name="clock" size={20} color={c.accentInk} />
          <Text variant="label" weight="medium" color="accentInk" style={{ flex: 1 }}>
            {t('topic.held')}
          </Text>
        </View>
      ) : topic.status === 'rejected' ? (
        <View style={{ flexDirection: 'row', gap: 10, padding: 12, borderRadius: 16, backgroundColor: c.dangerSoft }}>
          <Icon name="warn" size={20} color={c.dangerInk} />
          <Text variant="label" weight="medium" color="dangerInk" style={{ flex: 1 }}>
            {topic.rejectReason ? t('topic.rejectedReason', { reason: topic.rejectReason }) : t('topic.rejected')}
          </Text>
        </View>
      ) : topic.status === 'closed' ? (
        <View style={{ flexDirection: 'row', gap: 10, padding: 12, borderRadius: 16, backgroundColor: c.surface2 }}>
          <Icon name="lock" size={20} color={c.ink2} />
          <Text variant="label" weight="medium" color="ink2" style={{ flex: 1 }}>
            {t('topic.closedNote')}
          </Text>
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Pressable
          disabled={!online}
          onPress={() => void toggleTopicLike(topic)}
          accessibilityRole="button"
          accessibilityLabel={topic.likedByMe ? t('card.unlike') : t('card.like')}
          accessibilityValue={{ text: t('card.likesA11y', { count: topic.likeCount }) }}
          accessibilityState={{ selected: topic.likedByMe }}
          style={{ minHeight: 44, paddingHorizontal: 14, borderRadius: 22, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: topic.likedByMe ? c.primarySoft : c.surface, borderWidth: border.hairline, borderColor: topic.likedByMe ? c.primary : c.line }}>
          <Icon name="heart" size={20} color={topic.likedByMe ? c.primary : c.ink2} filled={topic.likedByMe} />
          <Text variant="label" weight="bold" color={topic.likedByMe ? 'primaryText' : 'ink2'}>
            {topic.likeCount}
          </Text>
        </Pressable>
        <View style={{ minHeight: 44, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }} accessible accessibilityLabel={t('card.commentsA11y', { count: topic.commentCount })}>
          <Icon name="chat" size={20} color={c.ink2} />
          <Text variant="label" weight="bold" color="ink2">
            {topic.commentCount}
          </Text>
        </View>
        <View style={{ flex: 1 }} />
        {!topic.mine && moneyOn ? <Button kind="outline" height={44} full={false} icon="gift" label={t('topic.gift')} onPress={() => useUI.getState().openGift({ userId: author.id, nickname: author.nickname, context: 'topic', contextId: topic.id })} /> : null}
      </View>

      {!topic.mine && active && topic.callsAllowed ? <Button icon="mic" label={t('topic.talkTo', { name: author.nickname })} disabled={!online} onPress={() => openTalk(author, topic, 'topic')} /> : null}
      {!topic.mine && active && !topic.callsAllowed ? (
        <Text variant="label" weight="regular" color="ink2">
          {t('topic.callsOff', { name: author.nickname })}
        </Text>
      ) : null}

      {topic.mine && topic.status !== 'rejected' ? (
        <ListGroup label={t('topic.yours')}>
          {active ? <ListRow icon="hand" title={t('topic.requests')} sub={t('topic.requestsSub')} onPress={() => useUI.getState().setIncomingTrayOpen(true)} /> : null}
          {active ? <ListRow icon="mic" title={t('topic.allowCalls')} toggle={topic.callsAllowed} disabled={!online || working} onToggle={(v) => void update({ callsAllowed: v })} /> : null}
          {active ? <ListRow icon="chat" title={t('topic.allowComments')} toggle={topic.commentsAllowed} disabled={!online || working} onToggle={(v) => void update({ commentsAllowed: v })} /> : null}
          {active && moneyOn ? <ListRow icon="megaphone" title={topic.promoted ? t('topic.promotedRow') : t('topic.promote')} sub={topic.promoted && topic.promotedUntil ? t('topic.promotedUntil', { time: clockTime(topic.promotedUntil) }) : t('topic.promoteSub')} onPress={() => router.push(`/topic/${topic.id}/promote`)} /> : null}
          <ListRow icon="trash" danger title={t('topic.delete')} chevron={false} onPress={() => setConfirm('delete')} />
        </ListGroup>
      ) : null}
      {topic.mine && topic.status === 'rejected' ? <Button kind="dangerSoft" height={48} icon="trash" label={t('topic.delete')} onPress={() => setConfirm('delete')} /> : null}

      <SectionLabel style={{ marginTop: 8, marginBottom: 0, marginHorizontal: 0 }}>{t('topic.comments', { count: topic.commentCount })}</SectionLabel>
    </View>
  );

  const footer = !canComment ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 12, paddingBottom: insets.bottom + 12, borderTopWidth: border.hairline, borderTopColor: c.line }}>
      <Icon name={active ? 'chat' : 'lock'} size={18} color={c.ink3} />
      <Text variant="label" weight="regular" color="ink2" style={{ flex: 1 }}>
        {active ? t('topic.commentsOff') : topic.status === 'held' ? t('topic.held') : t('topic.closedNote')}
      </Text>
    </View>
  ) : (
    <View style={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: insets.bottom + 8, borderTopWidth: border.hairline, borderTopColor: c.line, backgroundColor: c.bg, gap: 6 }}>
      {replyTo?.author ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 8 }}>
          <Icon name="reply" size={16} color={c.ink2} />
          <Text variant="label" weight="regular" color="ink2" style={{ flex: 1, marginLeft: 6 }} numberOfLines={1}>
            {t('topic.replyingTo', { name: replyTo.author.nickname })}
          </Text>
          <IconButton icon="close" size={16} color={c.ink2} label={t('topic.cancelReply')} onPress={() => setReplyTo(null)} style={{ marginVertical: -8 }} />
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
        <View style={{ flex: 1, minHeight: 46, maxHeight: 120, borderRadius: radius.field, backgroundColor: c.surface, borderWidth: border.hairline, borderColor: c.line, paddingHorizontal: 14, justifyContent: 'center' }}>
          <TextInput
            ref={input}
            value={text}
            onChangeText={setText}
            placeholder={replyTo ? t('topic.replyPlaceholder') : t('topic.commentPlaceholder')}
            placeholderTextColor={c.ink3}
            selectionColor={c.primary}
            accessibilityLabel={replyTo ? t('topic.replyPlaceholder') : t('topic.commentPlaceholder')}
            maxLength={commentMax}
            multiline
            maxFontSizeMultiplier={2}
            style={[{ color: c.ink, fontFamily: fontFamily.regular, fontSize: 15, paddingVertical: 10 }, noOutline]}
          />
        </View>
        <IconButton icon="send" label={t('topic.sendComment')} bg={text.trim() && online ? c.primary : c.surface2} color={text.trim() && online ? c.primaryInk : c.ink3} disabled={!text.trim() || !online || sending} onPress={() => void send()} />
      </View>
      {text.length > commentMax - 50 ? (
        <Text variant="caption" color="ink3" align="right" style={{ paddingRight: 56 }}>
          {text.length}/{commentMax}
        </Text>
      ) : null}
    </View>
  );

  const target = commentMenu;
  const canDelete = !!target && (target.author?.id === myId || topic.mine);
  const isMineComment = !!target && target.author?.id === myId;

  return (
    <Screen edges={['top']} header={<TopBar back title={t('topic.title')} right={[{ icon: 'share', label: t('common:share'), onPress: () => shareTopic(topic) }, ...(topic.mine ? [] : [{ icon: 'more' as const, label: t('card.more'), onPress: () => setMenu(true) }])]} />}>
      <FlatList
        data={comments.comments}
        keyExtractor={(item) => item.id}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 24, gap: 14 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={head}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void refresh()} tintColor={c.primary} colors={[c.primary]} />}
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (comments.hasNextPage && !comments.isFetchingNextPage && online) void comments.fetchNextPage();
        }}
        renderItem={({ item }) => (
          <View style={{ gap: 10 }}>
            <CommentRow comment={item} topic={topic} onReply={startReply} onMenu={setCommentMenu} />
            {item.replies?.length ? (
              <View style={{ marginLeft: 46, gap: 10 }}>
                {item.replies.map((r) => (
                  <CommentRow key={r.id} comment={r} topic={topic} reply onReply={startReply} onMenu={setCommentMenu} />
                ))}
              </View>
            ) : null}
          </View>
        )}
        ListEmptyComponent={
          comments.isLoading ? (
            <SkeletonList count={3} height={64} style={{ padding: 0 }} />
          ) : comments.isError ? (
            <ErrorRetry style={{ flex: 0, paddingVertical: 16 }} title={t('topic.commentsFailed')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void comments.refetch()} />
          ) : (
            <View style={{ alignItems: 'center', paddingVertical: 24, gap: 4 }}>
              <Icon name="chat" size={28} color={c.ink3} />
              <Text weight="bold">{canComment ? t('topic.noComments') : t('topic.noCommentsClosed')}</Text>
              {canComment ? (
                <Pressable onPress={() => input.current?.focus()} accessibilityRole="button" accessibilityLabel={t('topic.writeFirst')} hitSlop={10} style={{ minHeight: 36, justifyContent: 'center' }}>
                  <Text weight="semibold" color="primaryText">
                    {t('topic.writeFirst')}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          )
        }
        ListFooterComponent={comments.isFetchingNextPage ? <Skeleton height={56} radius={16} /> : undefined}
      />
      {footer}

      <TopicMenu topic={topic} visible={menu} onClose={() => setMenu(false)} onHidden={back} />

      <Sheet visible={!!target} onClose={() => setCommentMenu(null)} title={t('topic.commentMenu')}>
        {target && canDelete ? <ListRow icon="trash" danger title={isMineComment ? t('topic.deleteComment') : t('topic.removeComment')} chevron={false} onPress={() => void deleteComment(target)} /> : null}
        {target?.author && !isMineComment ? (
          <>
            <ListRow
              icon="flag"
              title={t('topic.reportComment')}
              chevron={false}
              onPress={() => {
                setCommentMenu(null);
                useUI.getState().openReport({ type: 'comment', id: target.id, userId: target.author?.id, nickname: target.author?.nickname });
              }}
            />
            <ListRow
              icon="block"
              danger
              title={t('card.block', { name: target.author.nickname })}
              chevron={false}
              onPress={() => {
                const who = target.author;
                setCommentMenu(null);
                if (who) useUI.getState().openBlock({ userId: who.id, nickname: who.nickname, onBlocked: () => void comments.refetch() });
              }}
            />
          </>
        ) : null}
      </Sheet>

      <Dialog
        visible={confirm === 'delete'}
        onClose={() => setConfirm(null)}
        title={t('topic.deleteTitle')}
        message={t('topic.deleteBody')}
        actions={
          <>
            <Button kind="danger" icon="trash" label={t('topic.delete')} loading={working} onPress={() => void remove()} />
            <Button kind="ghost" height={44} full label={t('common:cancel')} onPress={() => setConfirm(null)} />
          </>
        }
      />
    </Screen>
  );
}
