// The Chat tab of a club (K2): live messages, reply / react / mention, and the composer for members.
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, View } from 'react-native';

import { ApiError } from '@/api/client';
import { clubsApi, type ClubMessageInput } from '@/api/clubs';
import type { Club, ClubMessage } from '@/api/models';
import { uploadsApi } from '@/api/uploads';
import { ActionSheet } from '@/features/chats/ActionSheet';
import { Composer, type ComposerHandle } from '@/features/chats/Composer';
import { flat } from '@/features/chats/data';
import { errorCode, showError } from '@/features/chats/errors';
import { avatarUri, clockTime, daysAgo, dayLabel, useCooldown, useMyId, useSlow } from '@/features/chats/format';
import { DayChip, PhotoBubble, PhotoViewer, ReactionPicker, ReplyQuote, RichText, StickerView, useLinkWarning } from '@/features/chats/MessageParts';
import { VoiceNote } from '@/features/chats/VoiceNote';
import { useOnline } from '@/lib/online';
import { socket, useSocketEvent } from '@/realtime/socket';
import { toast, useConfig, useLimit, useUI } from '@/state';
import { border, useTheme } from '@/theme';
import { Avatar, EmptyState, ErrorRetry, Icon, SkeletonList, Tag, Text } from '@/ui';

import { patchClubMessage, removeClubMessage, upsertClubMessage, useClubMessages } from './data';
import { can } from './permissions';

type RowProps = {
  msg: ClubMessage;
  own: boolean;
  role: 'leader' | 'admin' | null;
  quote: { title: string; text: string } | null;
  onLongPress: (m: ClubMessage) => void;
  onProfile: (userId: string) => void;
  onLink: (url: string) => void;
  onOpenPhoto: (url: string) => void;
};

const MessageRow = memo(function MessageRow({ msg, own, role, quote, onLongPress, onProfile, onLink, onOpenPhoto }: RowProps) {
  const { c } = useTheme();
  const { t } = useTranslation('clubs');
  const name = msg.author?.nickname ?? t('common:unavailableUser');

  if (msg.kind === 'system')
    return (
      <Text variant="caption" color="ink2" align="center" style={{ marginVertical: 6, paddingHorizontal: 32 }}>
        {msg.text ?? ''}
      </Text>
    );

  let content;
  let bare = false;
  if (msg.kind === 'photo') content = <PhotoBubble url={msg.mediaUrl} onOpen={onOpenPhoto} />;
  else if (msg.kind === 'voice') content = <VoiceNote url={msg.mediaUrl} durationSec={msg.durationSec} own={own} />;
  else if (msg.kind === 'sticker') {
    bare = true;
    content = <StickerView id={msg.text} />;
  } else if (msg.kind === 'gift') {
    bare = true;
    content = (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 34, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 17, backgroundColor: c.accentSoft }}>
        <Icon name="gift" size={16} color={c.accentInk} />
        <Text variant="label" style={{ color: c.accentInk, flexShrink: 1 }}>
          {msg.text ?? t('chat.gift')}
        </Text>
      </View>
    );
  } else content = <RichText text={msg.text ?? ''} own={own} onLink={onLink} />;

  const bubble = (
    <Pressable
      onLongPress={() => onLongPress(msg)}
      delayLongPress={300}
      accessibilityRole="button"
      accessibilityLabel={[own ? t('chat.you') : name, msg.kind === 'text' ? (msg.text ?? '') : t(`chat.kind.${msg.kind}`), clockTime(msg.createdAt)].join(', ')}
      accessibilityHint={t('chat.messageHint')}
      style={bare ? undefined : { maxWidth: 270, borderRadius: 16, paddingHorizontal: msg.kind === 'photo' ? 6 : 14, paddingVertical: msg.kind === 'photo' ? 6 : 9, backgroundColor: own ? c.primary : c.surface, borderWidth: own ? 0 : border.hairline, borderColor: c.line }}>
      {quote ? <ReplyQuote title={quote.title} text={quote.text} own={own && !bare} /> : null}
      {content}
    </Pressable>
  );
  const reactions = (msg.reactions ?? []).filter((r) => r.count > 0);
  const reactionRow = reactions.length ? (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: -6, marginHorizontal: 8 }}>
      {reactions.map((r) => (
        <View key={r.emoji} style={{ flexDirection: 'row', alignItems: 'center', gap: 3, minHeight: 22, paddingHorizontal: 7, borderRadius: 11, backgroundColor: r.mine ? c.primarySoft : c.surface, borderWidth: border.hairline, borderColor: r.mine ? c.primary : c.line }}>
          <Text size={12} allowFontScaling={false}>
            {r.emoji}
          </Text>
          <Text variant="micro" weight="bold" color="ink2">
            {r.count}
          </Text>
        </View>
      ))}
    </View>
  ) : null;

  if (own)
    return (
      <View style={{ alignItems: 'flex-end', paddingHorizontal: 16, marginVertical: 5 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
          <Text variant="micro" color="ink3" style={{ marginBottom: 4 }}>
            {clockTime(msg.createdAt)}
          </Text>
          {bubble}
        </View>
        {reactionRow}
      </View>
    );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 16, marginVertical: 5 }}>
      <Pressable onPress={() => msg.author && onProfile(msg.author.id)} disabled={!msg.author} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('chat.openProfile', { name })}>
        <Avatar name={name} uri={avatarUri(msg.author)} size={28} />
      </Pressable>
      <View style={{ flexShrink: 1, alignItems: 'flex-start' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
          <Text variant="caption" weight="bold" color="ink2" numberOfLines={1} style={{ flexShrink: 1 }}>
            {name}
          </Text>
          {role ? <Tag label={t(`role.${role}`)} tone={role === 'leader' ? 'gold' : 'soft'} /> : null}
          <Text variant="micro" color="ink3">
            {clockTime(msg.createdAt)}
          </Text>
        </View>
        {bubble}
        {reactionRow}
      </View>
    </View>
  );
});

export function ClubChat({ club, onPlus }: { club: Club; /** The + button: photo, topic, room. */ onPlus: (pickPhoto: () => void) => void }) {
  const { c } = useTheme();
  const { t } = useTranslation('clubs');
  const online = useOnline();
  const myId = useMyId();
  const features = useConfig().features;
  const maxChars = useLimit('messageMax', 2000);
  const maxVoice = useLimit('clubVoiceMaxSec', 120);
  const member = club.myStatus === 'member';
  const q = useClubMessages(club.id, true);
  const messages = useMemo(() => flat(q.data).filter((m) => !m.hidden), [q.data]);
  const slow = useSlow(q.isLoading);

  const [menuFor, setMenuFor] = useState<ClubMessage | null>(null);
  const [reply, setReply] = useState<ClubMessage | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [giftPick, setGiftPick] = useState(false);
  const [sending, setSending] = useState(0);
  const composer = useRef<ComposerHandle>(null);
  const link = useLinkWarning();
  const [cooldown, startCooldown] = useCooldown();

  // Live messages for this club while the page is open (and again after a reconnect).
  useEffect(() => {
    const sub = () => socket.send('club.subscribe', { clubId: club.id });
    sub();
    const off = socket.onStatus((s) => {
      if (s === 'open') {
        sub();
        void q.refetch();
      }
    });
    return () => {
      off();
      socket.send('club.unsubscribe', { clubId: club.id });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [club.id]);
  useSocketEvent<ClubMessage>('club.message', (m) => {
    if (m?.clubId === club.id) upsertClubMessage(m);
  });
  useSocketEvent<{ id: string; clubId: string }>('club.message.removed', (e) => {
    if (e?.clubId === club.id) removeClubMessage(club.id, e.id);
  });

  const send = useCallback(
    async (build: () => Promise<ClubMessageInput>) => {
      const replyTo = reply?.id;
      setReply(null);
      setSending((n) => n + 1);
      try {
        const input = await build();
        const msg = await clubsApi.sendMessage(club.id, { ...input, replyTo });
        upsertClubMessage(msg);
        // Leaders and admins are not slowed down.
        if (club.slowModeSec > 0 && club.myRole === 'member') startCooldown(club.slowModeSec);
      } catch (e) {
        if (e instanceof ApiError && e.code === 'slow_mode') {
          const wait = Number(e.details.retryInSec) || club.slowModeSec || 5;
          startCooldown(wait);
          toast(t('chat.slowWait', { count: wait }));
        } else showError(e);
      } finally {
        setSending((n) => n - 1);
      }
    },
    [club.id, club.slowModeSec, club.myRole, reply, t, startCooldown],
  );

  const pickPhoto = useCallback(async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
      const uri = res.canceled ? null : res.assets?.[0]?.uri;
      if (!uri) return;
      void send(async () => ({ kind: 'photo', uploadId: (await uploadsApi.image(uri, 'chat_photo')).uploadId }));
    } catch {
      toast(t('chat.photoFailed'), 'error');
    }
  }, [send, t]);

  const react = (m: ClubMessage, emoji: string | null) => {
    setMenuFor(null);
    const before = m.reactions;
    patchClubMessage(club.id, m.id, (x) => {
      const cleared = (x.reactions ?? []).map((r) => (r.mine ? { ...r, mine: false, count: r.count - 1 } : r)).filter((r) => r.count > 0);
      if (!emoji) return { ...x, reactions: cleared };
      return { ...x, reactions: cleared.some((r) => r.emoji === emoji) ? cleared.map((r) => (r.emoji === emoji ? { ...r, mine: true, count: r.count + 1 } : r)) : [...cleared, { emoji, count: 1, mine: true }] };
    });
    clubsApi.react(club.id, m.id, emoji).then(
      (res) => res && typeof res === 'object' && upsertClubMessage(res),
      (e) => {
        patchClubMessage(club.id, m.id, (x) => ({ ...x, reactions: before }));
        showError(e);
      },
    );
  };
  const remove = (m: ClubMessage) => {
    clubsApi.deleteMessage(club.id, m.id).then(
      () => removeClubMessage(club.id, m.id),
      (e) => showError(e),
    );
  };

  const leaderIds = useMemo(() => (club.leaders ?? []).map((u) => u.id), [club.leaders]);
  const roleOf = (userId: string | undefined): 'leader' | 'admin' | null => {
    const i = userId ? leaderIds.indexOf(userId) : -1;
    return i < 0 ? null : i === 0 ? 'leader' : 'admin';
  };
  const previewOf = (m: ClubMessage) => (m.kind === 'text' ? (m.text ?? '') : t(`chat.kind.${m.kind}`));
  const quoteOf = (replyTo: string | null) => {
    if (!replyTo) return null;
    const m = messages.find((x) => x.id === replyTo);
    return m ? { title: m.author?.id === myId ? t('chat.you') : (m.author?.nickname ?? t('common:unavailableUser')), text: previewOf(m) } : { title: t('chat.reply'), text: t('chat.originalGone') };
  };
  // The composer's gift button (K2): to the person being replied to, or else pick from who wrote recently.
  const giftPeople = useMemo(() => {
    const seen = new Map<string, { id: string; nickname: string }>();
    for (let i = 0; i < messages.length && seen.size < 8; i++) { // newest first
      const a = messages[i]?.author;
      if (a && a.id !== myId && !seen.has(a.id)) seen.set(a.id, { id: a.id, nickname: a.nickname });
    }
    return [...seen.values()];
  }, [messages, myId]);
  const giftTo = (p: { id: string; nickname: string }) => useUI.getState().openGift({ userId: p.id, nickname: p.nickname, context: 'club', contextId: club.id });
  const pickGiftFor = () => {
    const to = reply?.author;
    if (to && to.id !== myId) return giftTo(to);
    if (!giftPeople.length) return toast(t('chat.giftNobody'));
    setGiftPick(true);
  };

  const openProfile = useCallback((userId: string) => router.push(`/user/${userId}`), []);

  let body;
  if (q.isLoading && !slow) body = <SkeletonList count={5} height={52} />;
  else if (q.isError || slow) {
    const forbidden = errorCode(q.error) === 'forbidden';
    body = forbidden ? <EmptyState icon="lock" title={t('chat.membersOnlyTitle')} message={t('chat.membersOnly')} /> : <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void q.refetch()} />;
  } else if (messages.length === 0) body = <EmptyState icon="chat" title={t('chat.emptyTitle')} message={member ? t('chat.empty') : t('chat.emptyVisitor')} actionLabel={member ? t('chat.emptyAction') : undefined} onAction={() => composer.current?.focus()} />;
  else
    body = (
      <FlatList
        data={messages}
        inverted
        keyExtractor={(m) => m.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingVertical: 8 }}
        onEndReachedThreshold={0.3}
        onEndReached={() => {
          if (member && q.hasNextPage && !q.isFetchingNextPage) void q.fetchNextPage();
        }}
        ListFooterComponent={
          q.isFetchingNextPage ? (
            <SkeletonList count={2} height={40} />
          ) : !member ? (
            <Text variant="caption" color="ink3" align="center" style={{ marginVertical: 12, paddingHorizontal: 32 }}>
              {t('chat.visitorNote')}
            </Text>
          ) : undefined
        }
        renderItem={({ item, index }) => {
          const older = messages[index + 1];
          const showDay = !older || daysAgo(older.createdAt) !== daysAgo(item.createdAt);
          return (
            <View>
              {showDay ? <DayChip label={dayLabel(item.createdAt)} /> : null}
              <MessageRow msg={item} own={!!myId && item.author?.id === myId} role={roleOf(item.author?.id)} quote={quoteOf(item.replyTo)} onLongPress={setMenuFor} onProfile={openProfile} onLink={link.open} onOpenPhoto={setPhoto} />
            </View>
          );
        }}
      />
    );

  const m = menuFor;
  const mine = !!m && !!myId && m.author?.id === myId;
  const author = m?.author ?? null;
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }}>{body}</View>
      {member ? (
        <Composer
          ref={composer}
          placeholder={t('chat.placeholder')}
          maxLength={maxChars}
          maxVoiceSec={maxVoice}
          disabled={!online}
          cooldownSec={cooldown}
          note={
            club.slowModeSec > 0 ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, marginBottom: 4, paddingHorizontal: 16 }}>
                <Icon name="clock" size={12} color={c.ink3} />
                <Text variant="micro" color="ink2">
                  {cooldown > 0 ? t('chat.slowCountdown', { count: cooldown }) : t('chat.slowMode', { count: club.slowModeSec })}
                </Text>
              </View>
            ) : sending > 0 ? (
              <Text variant="micro" color="ink3" align="center" style={{ marginBottom: 4 }}>
                {t('chat.sending')}
              </Text>
            ) : null
          }
          left={{ icon: 'plus', label: t('chat.more'), onPress: () => onPlus(() => void pickPhoto()) }}
          onGift={features?.money !== false ? pickGiftFor : undefined}
          onSendText={(text) => void send(async () => ({ kind: 'text', text }))}
          onSendSticker={(stickerId) => void send(async () => ({ kind: 'sticker', stickerId }))}
          onSendVoice={(uri, durationSec) => void send(async () => ({ kind: 'voice', uploadId: (await uploadsApi.voice(uri)).uploadId, durationSec: Math.max(1, Math.round(durationSec)) }))}
          reply={reply ? { title: reply.author?.id === myId ? t('chat.you') : (reply.author?.nickname ?? t('common:unavailableUser')), text: previewOf(reply) } : null}
          onCancelReply={() => setReply(null)}
        />
      ) : null}

      <ActionSheet
        visible={giftPick}
        onClose={() => setGiftPick(false)}
        title={t('chat.giftWho')}
        actions={giftPeople.map((p) => ({ key: p.id, icon: 'gift' as const, label: p.nickname, onPress: () => giftTo(p) }))}
      />
      <ActionSheet
        visible={!!m}
        onClose={() => setMenuFor(null)}
        header={m && member ? <ReactionPicker mine={m.reactions?.find((r) => r.mine)?.emoji} onPick={(e) => react(m, e)} /> : null}
        actions={
          m
            ? [
                member && { key: 'reply', icon: 'reply', label: t('chat.reply'), onPress: () => { setReply(m); composer.current?.focus(); } },
                member && !mine && !!author && { key: 'mention', icon: 'user', label: t('chat.mention', { name: author.nickname }), onPress: () => composer.current?.insert(`@${author.nickname.replace(/\s+/g, '_')} `) },
                m.kind === 'text' && !!m.text && { key: 'copy', icon: 'doc', label: t('chat.copy'), onPress: () => { void Clipboard.setStringAsync(m.text ?? '').then(() => toast(t('chat.copied'), 'success')).catch(() => {}); } },
                !mine && !!author && features?.money !== false && member && { key: 'gift', icon: 'gift', label: t('chat.sendGift', { name: author.nickname }), onPress: () => useUI.getState().openGift({ userId: author.id, nickname: author.nickname, context: 'club', contextId: club.id }) },
                (mine || can(club.myRole, 'moderate')) && { key: 'delete', icon: 'trash', label: mine ? t('chat.delete') : t('chat.deleteAsMod'), danger: true, disabled: !online, onPress: () => remove(m) },
                // The shared ReportTarget type has no 'club_message' yet; the API contract does.
                !mine && { key: 'report', icon: 'flag', label: t('chat.report'), danger: true, onPress: () => useUI.getState().openReport({ type: 'club_message', id: m.id, userId: author?.id, nickname: author?.nickname }) },
                !mine && !!author && { key: 'block', icon: 'block', label: t('chat.block', { name: author.nickname }), danger: true, onPress: () => useUI.getState().openBlock({ userId: author.id, nickname: author.nickname, onBlocked: () => void q.refetch() }) },
              ]
            : []
        }
      />
      <PhotoViewer url={photo} onClose={() => setPhoto(null)} />
      {link.dialog}
    </View>
  );
}
