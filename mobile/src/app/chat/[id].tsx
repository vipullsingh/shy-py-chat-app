// M2 Conversation. Spec: docs/screens/M2.md. Design: design/screens/light/M2-*.svg
import { useQuery } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { chatsApi, type MessageNewEvent, type TypingEvent } from '@/api/chats';
import type { Conversation, Message } from '@/api/models';
import { uploadsApi } from '@/api/uploads';
import { startRing } from '@/features/calls/callManager';
import { ActionSheet } from '@/features/chats/ActionSheet';
import { Composer, type ComposerHandle } from '@/features/chats/Composer';
import { chatKeys, flat, patchConversation, patchMessage, removeConversation, removeMessage, upsertConversation, upsertMessage, useConversation, useIsTyping, useMessages, useTyping } from '@/features/chats/data';
import { errorCode, showError } from '@/features/chats/errors';
import { avatarUri, daysAgo, dayLabel, newClientId, useMyId, useSlow } from '@/features/chats/format';
import { MessageBubble, type ChatItem, type Pending } from '@/features/chats/MessageBubble';
import { DayChip, PhotoViewer, ReactionPicker, useLinkWarning } from '@/features/chats/MessageParts';
import { useOnline } from '@/lib/online';
import { socket, useSocketEvent } from '@/realtime/socket';
import { queryClient, toast, useConfig, useLimit, useUI } from '@/state';
import { border, useTheme } from '@/theme';
import { Avatar, Button, Dialog, EmptyState, ErrorRetry, Field, Icon, IconButton, Screen, SkeletonList, Text } from '@/ui';

export default function M2Conversation() {
  const { id: rawId } = useLocalSearchParams<{ id: string }>();
  const id = String(rawId ?? '');
  const { c } = useTheme();
  const { t } = useTranslation('chats');
  const insets = useSafeAreaInsets();
  const online = useOnline();
  const myId = useMyId();
  const features = useConfig().features;
  const maxChars = useLimit('messageMax', 2000);
  const maxVoice = useLimit('voiceMessageMaxSec', 300);
  const everyoneMin = useLimit('deleteForAllSec', 3600) / 60;

  const convQ = useConversation(id);
  const conv = convQ.data ?? null;
  const peer = conv?.peer ?? null;
  const name = peer?.nickname ?? t('common:unavailableUser');
  const msgQ = useMessages(id, !!conv);
  const messages = useMemo(() => flat(msgQ.data), [msgQ.data]);
  const peerTyping = useIsTyping(id);

  const [pending, setPending] = useState<Pending[]>([]);
  const [reply, setReply] = useState<Message | null>(null);
  const [menuFor, setMenuFor] = useState<Message | null>(null);
  const [menuAt, setMenuAt] = useState(0);
  const openMenu = useCallback((msg: Message) => {
    setMenuFor(msg);
    setMenuAt(Date.now());
  }, []);
  const [headerMenu, setHeaderMenu] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [searching, setSearching] = useState(false);
  const [search, setSearch] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [calling, setCalling] = useState(false);
  const [answering, setAnswering] = useState(false);
  const composer = useRef<ComposerHandle>(null);
  const link = useLinkWarning();
  const slow = useSlow(convQ.isLoading || msgQ.isLoading);

  // ── Realtime ──
  useSocketEvent<MessageNewEvent>('message.new', (e) => {
    if (!e?.message) return;
    if (e.conversation) upsertConversation(e.conversation);
    upsertMessage(e.message);
    if (e.message.conversationId === id) useTyping.getState().clear(id);
  });
  useSocketEvent<Message>('message.updated', (m) => {
    if (m?.id && m.conversationId) patchMessage(m.conversationId, m.id, m);
  });
  useSocketEvent<Conversation>('conversation.updated', (cv) => {
    if (cv?.id) upsertConversation(cv);
  });
  useSocketEvent<TypingEvent>('typing', (e) => {
    if (e?.conversationId === id && e.userId !== myId) useTyping.getState().mark(id);
  });

  // Mark as read while the newest message from the other side is on screen.
  const lastRead = useRef<string | null>(null);
  const newest = messages[0];
  useEffect(() => {
    if (!newest || newest.fromMe || !conv || conv.status !== 'active' || lastRead.current === newest.id) return;
    lastRead.current = newest.id;
    chatsApi.read(id, newest.id).then(
      () => patchConversation(id, { unread: 0 }),
      () => {
        lastRead.current = null;
      },
    );
  }, [newest, conv, id]);

  const lastTyping = useRef(0);
  const sendTyping = useCallback(() => {
    const now = Date.now();
    if (now - lastTyping.current < 3000) return;
    lastTyping.current = now;
    socket.send('typing', { conversationId: id });
  }, [id]);

  // ── Sending (optimistic, with clientId so a retry never duplicates) ──
  const deliver = useCallback(
    async (p: Pending) => {
      setPending((list) => (list.some((x) => x.clientId === p.clientId) ? list.map((x) => (x.clientId === p.clientId ? { ...x, state: 'sending' } : x)) : [{ ...p, state: 'sending' }, ...list]));
      try {
        let uploadId = p.uploadId;
        if ((p.kind === 'photo' || p.kind === 'voice') && !uploadId && p.localUri) {
          const up = p.kind === 'photo' ? await uploadsApi.image(p.localUri, 'chat_photo') : await uploadsApi.voice(p.localUri);
          uploadId = up.uploadId;
          setPending((list) => list.map((x) => (x.clientId === p.clientId ? { ...x, uploadId } : x)));
        }
        const msg = await chatsApi.send(id, { kind: p.kind, text: p.text, uploadId, replyTo: p.replyTo, stickerId: p.stickerId, clientId: p.clientId });
        upsertMessage(msg);
        setPending((list) => list.filter((x) => x.clientId !== p.clientId));
        patchConversation(id, { lastMessage: msg, updatedAt: msg.createdAt });
      } catch (e) {
        setPending((list) => list.map((x) => (x.clientId === p.clientId ? { ...x, state: 'failed' } : x)));
        const code = errorCode(e);
        if (code === 'blocked' || code === 'not_found') void convQ.refetch();
        if (code && code !== 'network') showError(e);
      }
    },
    [id, convQ],
  );
  const queue = (part: Pick<Pending, 'kind'> & Partial<Pending>) => {
    void deliver({ clientId: newClientId(), state: 'sending', createdAt: new Date().toISOString(), replyTo: reply?.id, ...part });
    setReply(null);
  };

  const pickPhoto = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
      if (res.canceled || !res.assets?.[0]) return;
      queue({ kind: 'photo', localUri: res.assets[0].uri });
    } catch {
      toast(t('photo.pickFailed'), 'error');
    }
  };

  // ── Actions ──
  const call = async (type: 'voice' | 'video') => {
    if (!peer || calling) return;
    const talk = () => useUI.getState().openTalkRequest({ userId: peer.id, nickname: peer.nickname, avatarUrl: avatarUri(peer), rating: peer.rating, source: 'chat' });
    if (!conv?.canRing) return talk();
    setCalling(true);
    try {
      await startRing(peer.id, type);
    } catch (e) {
      if (errorCode(e) === 'ring_not_allowed') talk();
      else showError(e, { plus: false });
    } finally {
      setCalling(false);
    }
  };

  const react = (m: Message, emoji: string | null) => {
    setMenuFor(null);
    const before = m.reactions;
    patchMessage(id, m.id, (x) => ({ ...x, reactions: [...(x.reactions ?? []).filter((r) => !r.mine), ...(emoji ? [{ emoji, mine: true }] : [])] }));
    chatsApi.react(m.id, emoji).then(
      (res) => res && typeof res === 'object' && patchMessage(id, m.id, res),
      (e) => {
        patchMessage(id, m.id, { reactions: before });
        showError(e);
      },
    );
  };
  const del = (m: Message, scope: 'me' | 'everyone') => {
    chatsApi.deleteMessage(m.id, scope).then(
      () => (scope === 'me' ? removeMessage(id, m.id) : patchMessage(id, m.id, { status: 'deleted', text: null, mediaUrl: null })),
      (e) => showError(e),
    );
  };
  const reveal = (m: Message) => {
    patchMessage(id, m.id, { blurred: false });
    chatsApi.unblur(m.id).catch(() => {});
  };
  const setMuted = (muted: boolean) => {
    patchConversation(id, { muted });
    chatsApi.update(id, { muted }).catch((e) => {
      patchConversation(id, { muted: !muted });
      showError(e);
    });
  };
  const clear = () => {
    setConfirmClear(false);
    chatsApi.clear(id).then(
      () => {
        queryClient.setQueryData(chatKeys.messages(id), { pages: [{ items: [], nextCursor: null }], pageParams: [null] });
        patchConversation(id, { lastMessage: null, unread: 0 });
        toast(t('conv.cleared'), 'success');
      },
      (e) => showError(e),
    );
  };
  const answer = (accept: boolean) => {
    setAnswering(true);
    (accept ? chatsApi.accept(id) : chatsApi.decline(id))
      .then((res) => {
        if (accept) {
          upsertConversation(res && typeof res === 'object' ? res : { ...(conv as Conversation), status: 'active' });
          void queryClient.invalidateQueries({ queryKey: chatKeys.lists });
        } else {
          removeConversation(id);
          router.back();
        }
      })
      .catch((e) => showError(e))
      .finally(() => setAnswering(false));
  };

  // ── List data: pending first (newest), then server messages. The list is inverted. ──
  // Search runs on the server, so it covers the whole conversation and not only the loaded pages.
  const typed = searching ? search.trim() : '';
  const [term, setTerm] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setTerm(typed.length >= 2 ? typed : ''), 300);
    return () => clearTimeout(timer);
  }, [typed]);
  const found = useQuery({ queryKey: ['chat-search', id, term], queryFn: () => chatsApi.searchMessages(id, term), enabled: !!term && online, staleTime: 15_000 });
  const items = useMemo<ChatItem[]>(() => {
    const server = term ? (found.data?.items ?? []) : messages;
    return [...(term ? [] : pending.map((p) => ({ key: p.clientId, pending: p }))), ...server.map((m) => ({ key: m.id, message: m }))];
  }, [messages, pending, term, found.data]);
  const newestOwnId = useMemo(() => messages.find((m) => m.fromMe && m.status !== 'deleted')?.id, [messages]);
  const quoteOf = (replyTo: string | null | undefined) => {
    if (!replyTo) return null;
    const m = messages.find((x) => x.id === replyTo);
    return { title: m ? (m.fromMe ? t('message.you') : name) : t('message.reply'), text: m ? (m.kind === 'text' ? (m.text ?? '') : t(`kind.${m.kind}`)) : t('message.original') };
  };
  const stamp = (it: ChatItem) => it.message?.createdAt ?? it.pending?.createdAt ?? '';

  // ── Header ──
  const status = !peer ? '' : peer.inCall ? t('conv.inCall') : peer.online ? t('conv.online') : '';
  const header = (
    <View style={{ borderBottomWidth: border.hairline, borderBottomColor: c.line }}>
      <View style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingLeft: 4, paddingRight: 6 }}>
        <IconButton icon="back" label={t('common:back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/chats'))} />
        <Pressable onPress={() => peer && router.push(`/user/${peer.id}`)} disabled={!peer} accessibilityRole="button" accessibilityLabel={t('conv.viewProfileOf', { name })} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}>
          <Avatar name={name} uri={avatarUri(peer)} size={36} online={!!peer?.online} />
          <View style={{ flex: 1 }}>
            <Text weight="bold" size={16} numberOfLines={1}>
              {name}
            </Text>
            {status ? (
              <Text variant="caption" weight="medium" color={peer?.inCall ? 'ink2' : 'goodInk'} numberOfLines={1}>
                {status}
              </Text>
            ) : null}
          </View>
        </Pressable>
        {peer && conv?.status === 'active' ? (
          <>
            <IconButton icon="phone" label={t('conv.call')} onPress={() => void call('voice')} disabled={!online || calling} />
            {features?.video === false ? null : <IconButton icon="video" label={t('conv.video')} onPress={() => void call('video')} disabled={!online || calling} />}
          </>
        ) : null}
        <IconButton icon="more" label={t('common:more')} onPress={() => setHeaderMenu(true)} disabled={!conv} />
      </View>
      {searching ? <Field icon="search" placeholder={t('conv.searchPlaceholder')} value={search} onChangeText={setSearch} autoFocus height={44} style={{ marginHorizontal: 16, marginBottom: 8 }} rightIcon="close" rightLabel={t('list.closeSearch')} onRightPress={() => { setSearching(false); setSearch(''); }} /> : null}
    </View>
  );

  // ── Body ──
  let body;
  if ((convQ.isLoading || (conv && msgQ.isLoading)) && !slow) body = <SkeletonList count={6} height={44} />;
  else if (convQ.isError || msgQ.isError || slow) body = <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => { void convQ.refetch(); void msgQ.refetch(); }} />;
  else if (!conv) body = <EmptyState icon="chat" title={t('conv.goneTitle')} message={t('conv.gone')} actionLabel={t('conv.backToChats')} onAction={() => router.replace('/chats')} />;
  else if (term && found.isLoading) body = <SkeletonList count={4} height={44} />;
  else if (items.length === 0)
    body = term ? <EmptyState icon="search" title={t('list.noResultsTitle')} message={t('conv.searchEmpty')} /> : <EmptyState icon="chat" title={t('conv.emptyTitle', { name })} message={t('conv.empty')} actionLabel={t('conv.sayHi')} onAction={() => composer.current?.focus()} />;
  else
    body = (
      <FlatList
        data={items}
        inverted
        keyExtractor={(x) => x.key}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingVertical: 8 }}
        onEndReachedThreshold={0.3}
        onEndReached={() => {
          if (!term && msgQ.hasNextPage && !msgQ.isFetchingNextPage) void msgQ.fetchNextPage();
        }}
        ListHeaderComponent={
          peerTyping ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, marginTop: 4 }} accessible accessibilityLiveRegion="polite" accessibilityLabel={t('typing.long', { name })}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 36, paddingHorizontal: 16, borderRadius: 16, backgroundColor: c.surface, borderWidth: border.hairline, borderColor: c.line }}>
                {[0.5, 0.75, 1].map((o) => (
                  <View key={o} style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: c.ink3, opacity: o }} />
                ))}
              </View>
              <Text variant="caption" color="ink2">
                {t('typing.long', { name })}
              </Text>
            </View>
          ) : undefined
        }
        ListFooterComponent={msgQ.isFetchingNextPage ? <SkeletonList count={2} height={36} /> : undefined}
        renderItem={({ item, index }) => {
          const older = items[index + 1];
          const showDay = !older || daysAgo(stamp(older)) !== daysAgo(stamp(item));
          return (
            <View>
              {showDay && stamp(item) ? <DayChip label={dayLabel(stamp(item))} /> : null}
              <MessageBubble
                item={item}
                quote={quoteOf(item.message?.replyTo ?? item.pending?.replyTo)}
                showStatus={item.message?.id === newestOwnId}
                onLongPress={openMenu}
                onRetry={(p) => void deliver(p)}
                onLink={link.open}
                onReveal={reveal}
                onOpenPhoto={setPhoto}
              />
            </View>
          );
        }}
      />
    );

  // ── Bottom: composer, or why there is none ──
  const notice = (icon: 'block' | 'info' | 'clock', text: string, action?: { label: string; onPress: () => void }) => (
    <View style={{ backgroundColor: c.surface, borderTopWidth: border.hairline, borderTopColor: c.line, paddingHorizontal: 16, paddingTop: 12, paddingBottom: insets.bottom + 12, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Icon name={icon} size={20} color={c.ink2} />
        <Text variant="label" weight="medium" color="ink2" style={{ flex: 1 }}>
          {text}
        </Text>
      </View>
      {action ? <Button label={action.label} kind="outline" height={44} full onPress={action.onPress} /> : null}
    </View>
  );
  let bottom = null;
  if (!conv) bottom = null;
  else if (conv.status === 'unavailable' || !peer) bottom = notice('info', t('conv.unavailable'));
  else if (conv.status === 'blocked') bottom = notice('block', t('conv.blocked'), { label: t('conv.manageBlocked'), onPress: () => router.push('/settings/blocked') });
  else if (conv.status === 'request' && !conv.requestFromMe)
    bottom = (
      <View style={{ backgroundColor: c.surface, borderTopWidth: border.hairline, borderTopColor: c.line, paddingHorizontal: 16, paddingTop: 12, paddingBottom: insets.bottom + 12, gap: 10 }}>
        <Text variant="label" weight="medium" color="ink2">
          {t('request.prompt', { name })}
        </Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button label={t('common:decline')} kind="outline" height={48} full={false} style={{ flex: 1 }} onPress={() => answer(false)} disabled={answering || !online} />
          <Button label={t('common:accept')} icon="check" height={48} full={false} style={{ flex: 1 }} onPress={() => answer(true)} loading={answering} disabled={!online} />
        </View>
      </View>
    );
  else if (conv.status === 'request') bottom = notice('clock', t('request.sentNote', { name }));
  else
    bottom = (
      <Composer
        ref={composer}
        placeholder={t('composer.placeholder')}
        maxLength={maxChars}
        maxVoiceSec={maxVoice}
        disabled={!online}
        left={{ icon: 'image', label: t('composer.photo'), onPress: () => void pickPhoto() }}
        onGift={features?.money === false ? undefined : () => useUI.getState().openGift({ userId: peer.id, nickname: peer.nickname, context: 'chat', contextId: id })}
        onSendText={(text) => queue({ kind: 'text', text })}
        onSendSticker={(stickerId) => queue({ kind: 'sticker', stickerId })}
        onSendVoice={(uri, durationSec) => queue({ kind: 'voice', localUri: uri, durationSec })}
        onTyping={sendTyping}
        reply={reply ? { title: reply.fromMe ? t('message.you') : name, text: reply.kind === 'text' ? (reply.text ?? '') : t(`kind.${reply.kind}`) } : null}
        onCancelReply={() => setReply(null)}
      />
    );

  const m = menuFor;
  const canEveryone = !!m && m.fromMe && menuAt - Date.parse(m.createdAt) < everyoneMin * 60_000;
  return (
    <Screen edges={['top']} header={header}>
      <View style={{ flex: 1 }}>{body}</View>
      {bottom}

      <ActionSheet
        visible={!!m}
        onClose={() => setMenuFor(null)}
        header={m ? <ReactionPicker mine={m.reactions?.find((r) => r.mine)?.emoji} onPick={(e) => react(m, e)} /> : null}
        actions={
          m
            ? [
                conv?.status === 'active' && { key: 'reply', icon: 'reply', label: t('message.reply'), onPress: () => { setReply(m); composer.current?.focus(); } },
                m.kind === 'text' && !!m.text && { key: 'copy', icon: 'doc', label: t('message.copy'), onPress: () => { void Clipboard.setStringAsync(m.text ?? '').then(() => toast(t('message.copied'), 'success')).catch(() => {}); } },
                { key: 'delme', icon: 'trash', label: t('message.deleteForMe'), disabled: !online, onPress: () => del(m, 'me') },
                canEveryone && { key: 'delall', icon: 'trash', label: t('message.deleteForEveryone'), sub: t('message.deleteForEveryoneHint', { count: everyoneMin }), danger: true, disabled: !online, onPress: () => del(m, 'everyone') },
                !m.fromMe && !!peer && { key: 'report', icon: 'flag', label: t('common:report'), danger: true, onPress: () => useUI.getState().openReport({ type: 'message', id: m.id, userId: peer.id, nickname: peer.nickname }) },
              ]
            : []
        }
      />
      <ActionSheet
        visible={headerMenu}
        onClose={() => setHeaderMenu(false)}
        title={name}
        actions={[
          !!peer && { key: 'profile', icon: 'user', label: t('conv.viewProfile'), onPress: () => router.push(`/user/${peer.id}`) },
          !!conv && { key: 'mute', icon: 'moon', label: conv.muted ? t('list.unmute') : t('list.mute'), disabled: !online, onPress: () => setMuted(!conv.muted) },
          { key: 'search', icon: 'search', label: t('conv.search'), onPress: () => setSearching(true) },
          { key: 'clear', icon: 'trash', label: t('conv.clear'), disabled: !online, onPress: () => setConfirmClear(true) },
          !!peer && conv?.status !== 'blocked' && { key: 'block', icon: 'block', label: t('common:block'), danger: true, onPress: () => useUI.getState().openBlock({ userId: peer.id, nickname: peer.nickname, onBlocked: () => { patchConversation(id, { status: 'blocked' }); void queryClient.invalidateQueries({ queryKey: chatKeys.lists }); } }) },
          !!peer && { key: 'report', icon: 'flag', label: t('common:report'), danger: true, onPress: () => useUI.getState().openReport({ type: 'profile', id: peer.id, userId: peer.id, nickname: peer.nickname }) },
        ]}
      />
      <Dialog
        visible={confirmClear}
        onClose={() => setConfirmClear(false)}
        title={t('conv.clearTitle')}
        message={t('conv.clearMessage')}
        actions={
          <>
            <Button label={t('conv.clear')} kind="danger" icon="trash" onPress={clear} />
            <Button label={t('common:cancel')} kind="ghost" onPress={() => setConfirmClear(false)} />
          </>
        }
      />
      <PhotoViewer url={photo} onClose={() => setPhoto(null)} />
      {link.dialog}
    </Screen>
  );
}
