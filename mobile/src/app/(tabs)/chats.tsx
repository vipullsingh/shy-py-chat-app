// M1 Chat list. Spec: docs/screens/M1.md. Design: design/screens/light/M1-*.svg
import { useMutation } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, RefreshControl, View } from 'react-native';

import { chatsApi, type ConversationTab, type MessageNewEvent, type TypingEvent } from '@/api/chats';
import type { Conversation } from '@/api/models';
import { ActionSheet } from '@/features/chats/ActionSheet';
import { ConversationRow, RequestCard } from '@/features/chats/ConversationRow';
import { chatKeys, flat, patchConversation, removeConversation, sortConversations, syncChatsBadge, upsertConversation, upsertMessage, useActivityRealtime, useActivityUnread, useConversations, type Inf, useTyping } from '@/features/chats/data';
import { errorCode, showError } from '@/features/chats/errors';
import { useDebounced, useMyId, useSlow } from '@/features/chats/format';
import { useTabBarSpace } from '@/lib/layout';
import { useOnline } from '@/lib/online';
import { useSocketEvent } from '@/realtime/socket';
import { queryClient, toast, useBadges, useLimit, useUI } from '@/state';
import { useTheme } from '@/theme';
import { Button, Dialog, EmptyState, ErrorRetry, Field, Screen, SkeletonList, SwipeRow, Tabs, TopBar } from '@/ui';

export default function M1Chats() {
  const bottomPad = useTabBarSpace() + 16;
  const { c } = useTheme();
  const { t } = useTranslation('chats');
  const online = useOnline();
  const myId = useMyId();
  const maxPinned = useLimit('pinnedChatsMax', 5);
  const [tab, setTab] = useState<ConversationTab>('chats');
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const q = useDebounced(searching ? query.trim() : '', 300);
  const [menu, setMenu] = useState<Conversation | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Conversation | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const chats = useConversations('chats', tab === 'chats' ? q : '');
  const requests = useConversations('requests', tab === 'requests' ? q : '');
  const active = tab === 'chats' ? chats : requests;
  const items = tab === 'chats' ? sortConversations(flat(chats.data)) : flat(requests.data);
  const requestCount = flat(queryClient.getQueryData<Inf<Conversation>>(chatKeys.list('requests', '')) ?? requests.data).filter((r) => !r.requestFromMe).length;
  const activityDot = useActivityUnread();
  useActivityRealtime();
  const slow = useSlow(active.isLoading);

  // Keep the tab badge in step with what the lists show, and with the server's `badges` event.
  useEffect(() => {
    syncChatsBadge();
  }, [chats.data, requests.data]);
  useSocketEvent<{ chats?: number; clubs?: boolean }>('badges', (b) => {
    if (typeof b?.chats === 'number') useBadges.getState().set('chats', b.chats > 0 ? b.chats : null);
  });
  useSocketEvent<MessageNewEvent>('message.new', (e) => {
    if (!e?.conversation) return;
    upsertConversation(e.conversation);
    if (e.message) upsertMessage(e.message);
    useTyping.getState().clear(e.conversation.id);
  });
  useSocketEvent<Conversation>('conversation.updated', (conv) => {
    if (conv?.id) upsertConversation(conv);
  });
  useSocketEvent<TypingEvent>('typing', (e) => {
    if (e?.conversationId && e.userId !== myId) useTyping.getState().mark(e.conversationId);
  });

  const update = useMutation({
    mutationFn: ({ conv, patch }: { conv: Conversation; patch: { pinned?: boolean; muted?: boolean } }) => chatsApi.update(conv.id, patch),
    onMutate: ({ conv, patch }) => patchConversation(conv.id, patch),
    onError: (e, { conv, patch }) => {
      patchConversation(conv.id, { pinned: patch.pinned === undefined ? conv.pinned : !patch.pinned, muted: patch.muted === undefined ? conv.muted : !patch.muted });
      if (errorCode(e) === 'limit_reached' && patch.pinned) showError(e, { message: t('list.pinLimit', { count: maxPinned }), plus: false });
      else showError(e);
    },
  });
  const remove = useMutation({
    mutationFn: (conv: Conversation) => chatsApi.remove(conv.id),
    onSuccess: (_r, conv) => {
      removeConversation(conv.id);
      toast(t('list.deleted'), 'success');
    },
    onError: (e) => showError(e),
  });
  const answer = useMutation({
    mutationFn: ({ conv, accept }: { conv: Conversation; accept: boolean }) => (accept ? chatsApi.accept(conv.id) : chatsApi.decline(conv.id)),
    onMutate: ({ conv }) => setBusyId(conv.id),
    onSettled: () => setBusyId(null),
    onSuccess: (res, { conv, accept }) => {
      if (accept) {
        upsertConversation(res && typeof res === 'object' ? res : { ...conv, status: 'active' });
        void queryClient.invalidateQueries({ queryKey: chatKeys.lists });
        router.push(`/chat/${conv.id}`);
      } else {
        // Senders are never told about a decline.
        removeConversation(conv.id);
      }
    },
    onError: (e) => showError(e),
  });

  const pin = (conv: Conversation) => {
    if (!conv.pinned && sortConversations(flat(chats.data)).filter((x) => x.pinned).length >= maxPinned) {
      toast(t('list.pinLimit', { count: maxPinned }));
      return;
    }
    update.mutate({ conv, patch: { pinned: !conv.pinned } });
  };

  const header = (
    <>
      <TopBar
        title={t('list.title')}
        large
        right={[
          { icon: searching ? 'close' : 'search', label: searching ? t('list.closeSearch') : t('common:search'), onPress: () => { setSearching((s) => !s); setQuery(''); } },
          { icon: 'bell', label: activityDot ? t('list.activityNew') : t('list.activity'), dot: activityDot, onPress: () => router.push('/activity') },
        ]}
      />
      {searching ? <Field icon="search" placeholder={t('list.searchPlaceholder')} value={query} onChangeText={setQuery} autoFocus returnKeyType="search" height={44} style={{ marginHorizontal: 20, marginBottom: 8 }} rightIcon={query ? 'close' : undefined} onRightPress={() => setQuery('')} rightLabel={t('list.clearSearch')} /> : null}
      <Tabs
        value={tab}
        onChange={setTab}
        options={[
          { value: 'chats', label: t('list.tabChats') },
          { value: 'requests', label: t('list.tabRequests'), count: requestCount > 0 ? requestCount : undefined },
        ]}
      />
    </>
  );

  let body;
  if (active.isLoading && !slow) body = <SkeletonList count={6} height={60} />;
  else if (active.isError || (active.isLoading && slow)) body = <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void active.refetch()} />;
  else if (items.length === 0)
    body = q ? (
      <EmptyState icon="search" title={t('list.noResultsTitle')} message={t('list.noResults', { query: q })} actionLabel={t('list.clearSearch')} onAction={() => setQuery('')} />
    ) : tab === 'chats' ? (
      <EmptyState icon="chat" title={t('list.emptyTitle')} message={t('list.empty')} actionLabel={t('list.emptyAction')} onAction={() => router.navigate('/')} />
    ) : (
      <EmptyState icon="mail" title={t('list.noRequestsTitle')} message={t('list.noRequests')} actionLabel={t('list.seeChats')} onAction={() => setTab('chats')} />
    );
  else
    body = (
      <FlatList
        data={items}
        keyExtractor={(x) => x.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={tab === 'requests' ? { padding: 16, gap: 12, paddingBottom: bottomPad } : { paddingTop: 4, paddingBottom: bottomPad }}
        ItemSeparatorComponent={tab === 'chats' ? () => <View style={{ height: 1, backgroundColor: c.line, marginLeft: 82 }} /> : undefined}
        refreshControl={<RefreshControl refreshing={active.isRefetching && !active.isFetchingNextPage} onRefresh={() => void active.refetch()} tintColor={c.primary} colors={[c.primary]} />}
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (active.hasNextPage && !active.isFetchingNextPage) void active.fetchNextPage();
        }}
        renderItem={({ item }) =>
          tab === 'chats' ? (
            <SwipeRow
              actions={[
                { key: 'pin', icon: 'pin', label: item.pinned ? t('list.unpin') : t('list.pin'), disabled: !online, onPress: () => pin(item) },
                { key: 'mute', icon: 'moon', label: item.muted ? t('list.unmute') : t('list.mute'), disabled: !online, onPress: () => update.mutate({ conv: item, patch: { muted: !item.muted } }) },
                { key: 'delete', icon: 'trash', label: t('list.delete'), danger: true, disabled: !online, onPress: () => setConfirmDelete(item) },
              ]}>
              <ConversationRow conv={item} onPress={() => router.push(`/chat/${item.id}`)} onLongPress={() => setMenu(item)} />
            </SwipeRow>
          ) : (
            <RequestCard
              conv={item}
              busy={busyId === item.id}
              disabled={!online}
              onProfile={() => item.peer && router.push(`/user/${item.peer.id}`)}
              onOpen={() => router.push(`/chat/${item.id}`)}
              onAccept={() => answer.mutate({ conv: item, accept: true })}
              onDecline={() => answer.mutate({ conv: item, accept: false })}
              // Report the request message; with no message to point at, report the person (a conversation id is not a report target).
              onReport={() => item.peer && useUI.getState().openReport(item.lastMessage?.id ? { type: 'message', id: item.lastMessage.id, userId: item.peer.id, nickname: item.peer.nickname } : { type: 'profile', id: item.peer.id, userId: item.peer.id, nickname: item.peer.nickname })}
              onBlock={() => item.peer && useUI.getState().openBlock({ userId: item.peer.id, nickname: item.peer.nickname })}
            />
          )
        }
      />
    );

  return (
    <Screen edges={['top']} header={header}>
      {body}
      <ActionSheet
        visible={!!menu}
        onClose={() => setMenu(null)}
        title={menu?.peer?.nickname ?? t('common:unavailableUser')}
        actions={
          menu
            ? [
                { key: 'pin', icon: 'pin', label: menu.pinned ? t('list.unpin') : t('list.pin'), sub: menu.pinned ? undefined : t('list.pinHint', { count: maxPinned }), disabled: !online, onPress: () => pin(menu) },
                { key: 'mute', icon: 'moon', label: menu.muted ? t('list.unmute') : t('list.mute'), disabled: !online, onPress: () => update.mutate({ conv: menu, patch: { muted: !menu.muted } }) },
                { key: 'delete', icon: 'trash', label: t('list.delete'), danger: true, disabled: !online, onPress: () => setConfirmDelete(menu) },
              ]
            : []
        }
      />
      <Dialog
        visible={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        title={t('list.deleteTitle')}
        message={t('list.deleteMessage', { name: confirmDelete?.peer?.nickname ?? t('common:unavailableUser') })}
        actions={
          <>
            <Button
              label={t('list.delete')}
              kind="danger"
              icon="trash"
              onPress={() => {
                if (confirmDelete) remove.mutate(confirmDelete);
                setConfirmDelete(null);
              }}
            />
            <Button label={t('common:cancel')} kind="ghost" onPress={() => setConfirmDelete(null)} />
          </>
        }
      />
    </Screen>
  );
}
