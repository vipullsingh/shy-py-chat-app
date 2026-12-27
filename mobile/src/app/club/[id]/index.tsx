// K2 Club page. Spec: docs/screens/K2.md. Design: design/screens/light/K2-*.svg
import { useMutation } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Share, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError } from '@/api/client';
import { clubsApi } from '@/api/clubs';
import { ActionSheet } from '@/features/chats/ActionSheet';
import { showError } from '@/features/chats/errors';
import { compact, useSlow } from '@/features/chats/format';
import { ClubAbout } from '@/features/clubs/ClubAbout';
import { ClubChat } from '@/features/clubs/ClubChat';
import { ClubTopics } from '@/features/clubs/ClubTopics';
import { categoryIcon, clubKeys, useClub, useClubActions } from '@/features/clubs/data';
import { InviteFavesSheet } from '@/features/clubs/InviteFavesSheet';
import { LeadershipOffer } from '@/features/clubs/LeadershipOffer';
import { can } from '@/features/clubs/permissions';
import { languageName, useMeta } from '@/features/onboarding/useMeta';
import { useOnline } from '@/lib/online';
import { useSocketEvent } from '@/realtime/socket';
import { queryClient, useLimit, useUI } from '@/state';
import { avatarColors, useTheme } from '@/theme';
import { Button, Cover, Dialog, EmptyState, ErrorRetry, Field, Icon, Screen, Sheet, Skeleton, SkeletonList, Tabs, Tag, Text, TopBar, type IconName } from '@/ui';

export default function K2ClubPage() {
  const params = useLocalSearchParams<{ id: string; invite?: string }>();
  const id = String(params.id ?? '');
  const { c } = useTheme();
  const { t } = useTranslation('clubs');
  const insets = useSafeAreaInsets();
  const online = useOnline();
  const meta = useMeta().data;
  const maxTitle = useLimit('roomTitleMax', 60);
  const q = useClub(id);
  const club = q.data;
  const slow = useSlow(q.isLoading);
  const { join, leave, mute } = useClubActions();

  const [tab, setTab] = useState<'chat' | 'topics'>('chat');
  const [about, setAbout] = useState(false);
  const [menu, setMenu] = useState(false);
  const [plus, setPlus] = useState(false);
  const pickPhotoRef = useRef<(() => void) | null>(null);
  const [invite, setInvite] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [roomDialog, setRoomDialog] = useState(false);
  const [roomTitle, setRoomTitle] = useState('');

  // Coming from "Create club": offer to invite Faves once.
  const offered = useRef(false);
  useEffect(() => {
    if (params.invite === '1' && club && !offered.current) {
      offered.current = true;
      setInvite(true);
    }
  }, [params.invite, club]);

  // A room starting or ending in this club changes the live banner.
  useSocketEvent<{ clubId?: string }>('room.updated', (r) => {
    if (r?.clubId === id) void queryClient.invalidateQueries({ queryKey: clubKeys.one(id) });
  });
  useSocketEvent('room.ended', () => void queryClient.invalidateQueries({ queryKey: clubKeys.one(id) }));

  const startRoom = useMutation({
    mutationFn: () => clubsApi.startRoom(id, roomTitle.trim()),
    onSuccess: ({ room }) => {
      setRoomDialog(false);
      setRoomTitle('');
      void queryClient.invalidateQueries({ queryKey: clubKeys.one(id) });
      router.push(`/room/${room.id}`);
    },
    onError: (e) => showError(e),
  });

  const share = () => {
    if (club) void Share.share({ message: t('page.shareText', { name: club.name }) }).catch(() => {});
  };
  const postTopic = () => router.push({ pathname: '/topic/new', params: { clubId: id } });

  // ── Loading, removed, error ──
  if (!club) {
    const notFound = q.error instanceof ApiError && (q.error.status === 404 || q.error.code === 'not_found');
    return (
      <Screen header={<TopBar back title={notFound ? '' : t('page.title')} />}>
        {q.isLoading && !slow ? (
          <View>
            <Skeleton height={150} radius={0} />
            <View style={{ padding: 20, gap: 10 }}>
              <Skeleton width="60%" height={22} />
              <Skeleton width="80%" height={14} />
            </View>
            <SkeletonList count={4} height={52} />
          </View>
        ) : notFound ? (
          <EmptyState icon="users" title={t('page.removedTitle')} message={t('page.removed')} actionLabel={t('page.backToClubs')} onAction={() => router.replace('/clubs')} />
        ) : (
          <ErrorRetry title={t('common:error.loadTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void q.refetch()} />
        )}
      </Screen>
    );
  }

  const member = club.myStatus === 'member';
  const banned = club.myStatus === 'banned';
  const requested = club.myStatus === 'requested';
  const closed = club.access === 'private' && !member;
  const fg = avatarColors(club.name)[1];
  const mayStartRoom = member && can(club.myRole, 'startRoom', club);
  const mayManage = can(club.myRole, 'moderate');

  const round = (icon: IconName, label: string, onPress: () => void) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}>
      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.82)', alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={22} color={fg} />
      </View>
    </Pressable>
  );

  const header = (
    <View>
      <Cover seed={club.name} uri={club.coverUrl} height={96 + insets.top} icon={club.coverUrl ? undefined : categoryIcon(club.category)} />
      <View style={{ position: 'absolute', top: insets.top + 6, left: 8, right: 8, flexDirection: 'row' }}>
        {round('back', t('common:back'), () => (router.canGoBack() ? router.back() : router.replace('/clubs')))}
        <View style={{ flex: 1 }} />
        {round('share', t('page.share'), share)}
        {round('more', t('common:more'), () => setMenu(true))}
      </View>
      <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 10, flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="title" size={20} numberOfLines={2} accessibilityRole="header">
            {club.name}
          </Text>
          <Text size={12.5} color="ink2">
            {[t('page.members', { count: club.memberCount, members: compact(club.memberCount) }), languageName(meta, club.language), t(`access.${club.access}.short`)].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <Pressable onPress={() => setAbout(true)} accessibilityRole="button" accessibilityLabel={t('page.about')} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 }}>
          <Icon name="info" size={16} color={c.primaryText} />
          <Text variant="label" color="primaryText">
            {t('page.about')}
          </Text>
        </Pressable>
      </View>
      <LeadershipOffer club={club} />
      {club.live && !banned ? (
        <View style={{ marginHorizontal: 16, marginBottom: 8, borderRadius: 18, backgroundColor: c.goodSoft, paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1, gap: 3 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Tag label={t('live.badge')} tone="danger" />
              <Text size={14} weight="bold" numberOfLines={1} style={{ flex: 1, color: c.goodInk }}>
                {club.live.title}
              </Text>
            </View>
            <Text variant="caption" style={{ color: c.goodInk }}>
              {t('live.listening', { count: club.live.listeners })}
            </Text>
          </View>
          <Button label={t('live.listen')} icon="speaker" height={36} onPress={() => club.live && router.push(`/room/${club.live.roomId}`)} disabled={!online} accessibilityLabel={t('live.listenA11y', { title: club.live.title })} />
        </View>
      ) : null}
    </View>
  );

  let body;
  let footer = null;
  if (banned)
    body = <EmptyState icon="block" title={t('page.bannedTitle')} message={club.banReason ? `${t('page.bannedReason', { reason: club.banReason })}\n\n${t('page.banned')}` : t('page.banned')} actionLabel={t('page.appeal')} onAction={() => router.push('/settings/grievance')} />;
  else if (closed) {
    body = (
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 18, backgroundColor: c.surface2, padding: 14 }}>
          <Icon name="lock" size={20} color={c.ink2} />
          <Text variant="label" weight="medium" color="ink2" style={{ flex: 1 }}>
            {t('page.privateNote')}
          </Text>
        </View>
        <ClubAbout club={club} />
      </ScrollView>
    );
  } else {
    body = (
      <>
        <Tabs
          value={tab}
          onChange={setTab}
          options={[
            { value: 'chat', label: t('page.tabChat') },
            { value: 'topics', label: t('page.tabTopics') },
          ]}
        />
        {tab === 'chat' ? (
          <ClubChat
            club={club}
            onPlus={(pick) => {
              pickPhotoRef.current = pick;
              setPlus(true);
            }}
          />
        ) : (
          <ClubTopics clubId={id} member={member} onPost={postTopic} />
        )}
      </>
    );
    if (!member)
      footer = (
        <View style={{ backgroundColor: c.surface, borderTopWidth: 1, borderTopColor: c.line, paddingHorizontal: 20, paddingTop: 12, paddingBottom: insets.bottom + 12, gap: 8 }}>
          {requested ? (
            <Button label={t('card.requestSent')} kind="outline" icon="clock" disabled />
          ) : club.full ? (
            <Button label={t('page.full')} kind="outline" icon="users" disabled />
          ) : (
            <Button label={club.access === 'request' ? t('page.requestToJoin') : t('page.join')} onPress={() => join.mutate(club)} loading={join.isPending} disabled={!online} />
          )}
          <Text variant="caption" color="ink2" align="center">
            {requested ? t('page.requestedNote') : club.full ? t('page.fullNote') : t('page.visitorNote')}
          </Text>
        </View>
      );
  }

  return (
    <Screen edges={[]} header={header}>
      <View style={{ flex: 1 }}>{body}</View>
      {footer}
      {tab === 'topics' && member && !closed && !banned ? <View style={{ height: insets.bottom }} /> : null}

      <Sheet visible={about} onClose={() => setAbout(false)} title={t('page.aboutTitle', { name: club.name })}>
        <ClubAbout club={club} onNavigate={() => setAbout(false)} />
      </Sheet>

      <ActionSheet
        visible={menu}
        onClose={() => setMenu(false)}
        title={club.name}
        actions={[
          member && { key: 'members', icon: 'users', label: t('menu.members'), onPress: () => router.push(`/club/${id}/members`) },
          member && { key: 'invite', icon: 'star', label: t('menu.invite'), onPress: () => setInvite(true) },
          member && { key: 'topic', icon: 'megaphone', label: t('menu.postTopic'), onPress: postTopic },
          mayStartRoom && !club.live && { key: 'room', icon: 'mic', label: t('menu.startRoom'), disabled: !online, onPress: () => setRoomDialog(true) },
          mayManage && { key: 'settings', icon: 'settings', label: t('menu.settings'), onPress: () => router.push(`/club/${id}/settings`) },
          member && { key: 'mute', icon: 'moon', label: club.muted ? t('menu.unmute') : t('menu.mute'), sub: club.muted ? undefined : t('menu.muteHint'), disabled: !online, onPress: () => mute.mutate({ club, muted: !club.muted }) },
          { key: 'share', icon: 'share', label: t('page.share'), onPress: share },
          member && club.myRole !== 'leader' && { key: 'leave', icon: 'logout', label: t('menu.leave'), disabled: !online, onPress: () => setConfirmLeave(true) },
          { key: 'report', icon: 'flag', label: t('menu.report'), danger: true, onPress: () => useUI.getState().openReport({ type: 'club', id, nickname: club.name }) },
        ]}
      />
      <ActionSheet
        visible={plus}
        onClose={() => setPlus(false)}
        actions={[
          { key: 'photo', icon: 'image', label: t('plus.photo'), sub: t('plus.photoSub'), onPress: () => pickPhotoRef.current?.() },
          { key: 'topic', icon: 'megaphone', label: t('menu.postTopic'), onPress: postTopic },
          mayStartRoom && !club.live && { key: 'room', icon: 'mic', label: t('menu.startRoom'), onPress: () => setRoomDialog(true) },
          member && !mayStartRoom && !club.live && { key: 'room-off', icon: 'mic', label: t('menu.startRoom'), sub: club.roomsPaused ? t('plus.roomsPaused') : t(`plus.roomStarters.${club.roomStarters}`), disabled: true, onPress: () => {} },
        ]}
      />

      <Dialog
        visible={roomDialog}
        onClose={() => setRoomDialog(false)}
        title={t('room.startTitle')}
        message={t('room.startMessage')}
        actions={
          <>
            <Button label={t('room.startAction')} icon="mic" onPress={() => startRoom.mutate()} loading={startRoom.isPending} disabled={roomTitle.trim().length < 3 || !online} />
            <Button label={t('common:cancel')} kind="ghost" onPress={() => setRoomDialog(false)} />
          </>
        }>
        <Field label={t('room.titleLabel')} placeholder={t('room.titlePlaceholder')} value={roomTitle} onChangeText={setRoomTitle} maxLength={maxTitle} counter autoFocus />
      </Dialog>
      <Dialog
        visible={confirmLeave}
        onClose={() => setConfirmLeave(false)}
        title={t('leave.title', { name: club.name })}
        message={t('leave.message')}
        actions={
          <>
            <Button
              label={t('menu.leave')}
              kind="outline"
              icon="logout"
              onPress={() => {
                setConfirmLeave(false);
                leave.mutate(club, { onSuccess: () => void q.refetch() });
              }}
            />
            <Button label={t('common:cancel')} kind="ghost" onPress={() => setConfirmLeave(false)} />
          </>
        }
      />
      <InviteFavesSheet clubId={id} clubName={club.name} visible={invite} onClose={() => setInvite(false)} />
    </Screen>
  );
}
