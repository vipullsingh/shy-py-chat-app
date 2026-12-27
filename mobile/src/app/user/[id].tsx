// P2 Other profile. Spec: docs/screens/P2.md. Design: design/screens/light/P2-*.svg
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, ScrollView, View } from 'react-native';

import { ApiError } from '@/api/client';
import type { UserProfile } from '@/api/models';
import { profileApi } from '@/api/profile';
import { safetyApi } from '@/api/safety';
import { settingsApi } from '@/api/settings';
import { ChipSection, GiftsReceived, LanguageChips, ProfileHero, Stats, TopicsAndClubs, shareProfile, useRatingStat } from '@/features/profile/ProfileParts';
import { explain, fmtNum, go, qk, showError, useMeta, useMoneyEnabled, useSlow } from '@/features/profile/shared';
import { afterUnblock } from '@/features/safety/actions';
import { useOnline } from '@/lib/online';
import { useSocketEvent } from '@/realtime/socket';
import { useLimit } from '@/state/auth';
import { toast, useUI } from '@/state/ui';
import { useTheme } from '@/theme';
import { Avatar, Button, Card, Chip, Cover, Dialog, EmptyState, ErrorRetry, Field, Icon, IconButton, ListRow, Screen, SectionLabel, Sheet, Skeleton, Text, TopBar } from '@/ui';
import { useNames } from '@/features/onboarding/useMeta';

// A second modal cannot open while the first is still closing on iOS.
const afterSheet = (fn: () => void) => setTimeout(fn, Platform.OS === 'ios' ? 420 : 60);

function Loading() {
  const { t } = useTranslation();
  return (
    <View accessible accessibilityLabel={t('common:loading')} style={{ gap: 16 }}>
      <Skeleton height={104} radius={0} />
      <View style={{ paddingHorizontal: 20, gap: 14 }}>
        <Skeleton width={88} height={88} radius={44} style={{ marginTop: -60 }} />
        <Skeleton width="50%" height={24} />
        <Skeleton height={64} radius={22} />
        <Skeleton height={48} radius={12} />
        <Skeleton height={160} radius={22} />
      </View>
    </View>
  );
}

/** Blocked by me: nothing but the name and Unblock. */
function BlockedByMe({ userId, nickname, avatarUrl }: { userId: string; nickname: string; avatarUrl?: string | null }) {
  const { t } = useTranslation('profile');
  const online = useOnline();
  const unblock = useMutation({
    mutationFn: () => safetyApi.unblock(userId),
    onSuccess: () => {
      afterUnblock(userId);
      toast(t('blocked.unblocked', { name: nickname }), 'success');
    },
    onError: (e) => showError(e),
  });
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 }}>
      <Avatar name={nickname} uri={avatarUrl} size={88} />
      <Text variant="title" align="center">
        {nickname}
      </Text>
      <Text color="ink2" align="center">
        {t('p2.blockedBody')}
      </Text>
      <Button label={t('blocked.unblock')} kind="outline" icon="block" full={false} loading={unblock.isPending} disabled={!online} onPress={() => unblock.mutate()} style={{ alignSelf: 'center', marginTop: 8 }} />
    </View>
  );
}

function Compose({ user, visible, onClose }: { user: UserProfile; visible: boolean; onClose: () => void }) {
  const { t } = useTranslation('profile');
  const online = useOnline();
  const client = useQueryClient();
  const [text, setText] = useState('');
  const maxLen = useLimit('firstMessageMax', 500);
  const send = useMutation({
    mutationFn: () => profileApi.startConversation(user.id, text.trim()),
    onSuccess: (conversation) => {
      setText('');
      onClose();
      client.setQueryData(qk.user(user.id), (old: UserProfile | undefined) => (old ? { ...old, relation: { ...old.relation, conversationId: conversation.id } } : old));
      void client.invalidateQueries({ queryKey: ['conversations'] });
      if (conversation.status === 'request') toast(t('p2.requestSent', { name: user.nickname }), 'success');
      else afterSheet(() => go(`/chat/${conversation.id}`));
    },
    onError: (e) => {
      // Limit, Plus and restriction errors get their follow-up as a toast; the rest stays in the dialog.
      if (e instanceof ApiError && ['limit_reached', 'plus_required', 'restricted'].includes(e.code)) {
        onClose();
        afterSheet(() => showError(e));
      }
    },
  });
  return (
    <Dialog
      visible={visible}
      onClose={send.isPending ? undefined : onClose}
      title={t('p2.composeTitle', { name: user.nickname })}
      message={t('p2.composeBody')}
      actions={
        <>
          <Button label={t('common:send')} icon="send" loading={send.isPending} disabled={!text.trim() || !online} onPress={() => send.mutate()} />
          <Button label={t('common:cancel')} kind="outline" disabled={send.isPending} onPress={onClose} />
        </>
      }>
      <Field placeholder={t('p2.composeHint')} value={text} onChangeText={setText} multiline maxLength={maxLen} counter height={96} autoFocus error={send.isError ? explain(send.error) : null} />
    </Dialog>
  );
}

function Profile({ user }: { user: UserProfile }) {
  const { t } = useTranslation('profile');
  const names = useNames();
  const { c } = useTheme();
  const online = useOnline();
  const money = useMoneyEnabled();
  const meta = useMeta();
  const client = useQueryClient();
  const [menu, setMenu] = useState(false);
  const [photoId, setPhotoId] = useState<string | null>(null);
  const rel = user.relation;
  // Faves (P4) links here with ?compose=1 to go straight to the chat or the first message.
  const { compose: wantsCompose } = useLocalSearchParams<{ compose?: string }>();
  const [compose, setCompose] = useState(wantsCompose === '1' && !rel.conversationId && rel.canMessage);
  const openedChat = useRef(false);
  useEffect(() => {
    if (wantsCompose !== '1' || !rel.conversationId || openedChat.current) return;
    openedChat.current = true;
    router.replace(`/chat/${rel.conversationId}` as never);
  }, [wantsCompose, rel.conversationId]);
  const rating = useRatingStat(user.rating);
  const name = user.nickname;

  const patch = (relation: Partial<UserProfile['relation']>) => client.setQueryData(qk.user(user.id), (old: UserProfile | undefined) => (old ? { ...old, relation: { ...old.relation, ...relation } } : old));

  const fave = useMutation({
    mutationFn: (on: boolean) => (on ? profileApi.addFave(user.id) : profileApi.removeFave(user.id)),
    onMutate: (on) => patch({ isFave: on }),
    onSuccess: (_d, on) => {
      toast(on ? t('p2.faved', { name }) : t('p2.unfaved', { name }), 'success');
      void client.invalidateQueries({ queryKey: ['faves'] });
      void client.invalidateQueries({ queryKey: qk.me });
    },
    onError: (e, on) => {
      patch({ isFave: !on });
      showError(e);
    },
  });
  const leaveFans = useMutation({
    mutationFn: () => profileApi.removeFan(user.id),
    onSuccess: () => {
      patch({ favedMe: false });
      void client.invalidateQueries({ queryKey: ['faves'] });
      toast(t('p2.removedFromTheirs', { name }), 'success');
    },
    onError: (e) => showError(e),
  });

  const status = user.inCall ? { label: t('status.inCall'), tone: 'muted' as const } : user.available ? { label: t('status.available'), tone: 'good' as const } : user.online ? { label: t('status.online'), tone: 'good' as const } : null;
  const talkOff = user.inCall ? t('p2.busy') : !user.acceptingRequests || !rel.canTalk ? t('p2.notAccepting') : null;
  const shared = new Set(user.sharedInterests);
  const otherInterests = user.interests.filter((i) => !shared.has(i));
  const photos = user.photos.filter((p) => p.status === 'ok');
  const complimentName = (tag: string) => t(`compliment.${tag}`, { defaultValue: meta.data?.complimentTags.find((k) => k.key === tag)?.name ?? tag });

  const talk = () => useUI.getState().openTalkRequest({ userId: user.id, nickname: name, avatarUrl: user.avatar.url, rating: user.rating, source: 'profile' });
  const message = () => (rel.conversationId ? go(`/chat/${rel.conversationId}`) : setCompose(true));
  const pick = (fn: () => void) => {
    setMenu(false);
    afterSheet(fn);
  };

  return (
    <Screen
      header={
        <TopBar
          back
          right={[
            ...(money ? [{ icon: 'gift' as const, label: t('p2.gift', { name }), onPress: () => useUI.getState().openGift({ userId: user.id, nickname: name, context: 'profile', contextId: user.id }) }] : []),
            { icon: 'more' as const, label: t('p2.more'), onPress: () => setMenu(true) },
          ]}
        />
      }
      footer={
        <View style={{ gap: 6 }}>
          {talkOff ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} accessibilityLiveRegion="polite">
              <Icon name={user.inCall ? 'phone' : 'info'} size={16} color={c.ink2} />
              <Text variant="caption" color="ink2" style={{ flex: 1 }}>
                {talkOff}
              </Text>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Button label={t('p2.talk')} icon="mic" full={false} style={{ flex: 1.4 }} disabled={!!talkOff || !online} onPress={talk} />
            <Button label={t('p2.message')} kind="outline" full={false} style={{ flex: 1, marginBottom: 4 }} disabled={(!rel.canMessage && !rel.conversationId) || !online} onPress={message} />
            <IconButton icon="heart" label={rel.isFave ? t('p2.removeFave') : t('p2.addFave')} size={26} color={rel.isFave ? c.primary : c.ink2} bg={c.surface2} disabled={!online || fave.isPending} onPress={() => fave.mutate(!rel.isFave)} style={{ marginBottom: 4 }} />
          </View>
        </View>
      }>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24, gap: 18 }}>
        <ProfileHero user={user} title={user.age != null ? `${name}, ${user.age}` : name} lines={[names.state(user.state), user.gender ? t(`gender.${user.gender}`, { defaultValue: user.gender }) : null]} status={status} />

        {rel.favedMe || rel.isFave ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 20 }}>
            {rel.isFave ? <Chip label={t('p2.inYourFaves')} icon="heart" tone="soft" height={30} /> : null}
            {rel.favedMe ? <Chip label={t('p2.favedYou')} icon="heart" tone="muted" height={30} /> : null}
          </View>
        ) : null}

        {user.privateProfile ? (
          <Card tone="muted" style={{ marginHorizontal: 20, flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <Icon name="lock" size={24} color={c.ink2} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text weight="bold">{t('p2.privateTitle')}</Text>
              <Text variant="caption" color="ink2">
                {t('p2.privateBody', { name })}
              </Text>
            </View>
          </Card>
        ) : (
          <>
            <Stats items={[rating, ...(user.callCount != null ? [{ label: t('stat.calls'), value: fmtNum(user.callCount) }] : [])]} />

            <View style={{ paddingHorizontal: 20, gap: 14 }}>
              {user.bio ? <Text>{user.bio}</Text> : null}
              <LanguageChips languages={user.languages} />
              <ChipSection title={user.sharedInterests.length ? t('p2.sharedInterests', { count: user.sharedInterests.length }) : undefined} items={user.sharedInterests.map(names.interest)} tone="soft" />
              <ChipSection title={user.sharedInterests.length && otherInterests.length ? t('p2.otherInterests') : undefined} items={otherInterests.map(names.interest)} />
              {user.sharedClubs.length ? (
                <View>
                  <SectionLabel>{t('p2.sharedClubs')}</SectionLabel>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {user.sharedClubs.map((club) => (
                      <Chip key={club.id} label={club.name} icon="users" onPress={() => go(`/club/${club.id}`)} />
                    ))}
                  </View>
                </View>
              ) : null}
              <ChipSection title={user.compliments.length ? t('p2.compliments') : undefined} items={user.compliments.map((k) => `${complimentName(k.tag)} · ${k.count}`)} tone="good" />
            </View>

            {photos.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: 20 }}>
                {photos.map((p, i) => (
                  <Pressable key={p.id} onPress={() => setPhotoId(p.id)} accessibilityRole="imagebutton" accessibilityLabel={t('p2.photo', { n: i + 1, name })} accessibilityHint={t('p2.photoHint')}>
                    <Cover seed={p.id} uri={p.url} width={104} height={136} radius={18} />
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}

            <GiftsReceived gifts={user.gifts} />
            <TopicsAndClubs userId={user.id} ownerName={name} />
          </>
        )}
      </ScrollView>

      <Sheet visible={menu} onClose={() => setMenu(false)} title={name}>
        <View style={{ marginHorizontal: -16, paddingBottom: 8 }}>
          <ListRow icon="share" title={t('p2.share')} chevron={false} onPress={() => pick(() => void shareProfile(user.id, t('share.other', { name })))} />
          {rel.favedMe ? <ListRow icon="heart" title={t('p2.removeFromTheirs')} sub={t('p2.removeFromTheirsSub')} chevron={false} disabled={!online} onPress={() => pick(() => leaveFans.mutate())} /> : null}
          <ListRow icon="flag" title={t('p2.report', { name })} chevron={false} danger onPress={() => pick(() => useUI.getState().openReport({ type: 'profile', id: user.id, userId: user.id, nickname: name }))} />
          <ListRow icon="block" title={t('p2.block', { name })} chevron={false} danger onPress={() => pick(() => useUI.getState().openBlock({ userId: user.id, nickname: name }))} />
        </View>
      </Sheet>

      <Sheet visible={!!photoId} onClose={() => setPhotoId(null)} title={t('p2.photoMenu')}>
        <View style={{ marginHorizontal: -16, paddingBottom: 8 }}>
          <ListRow
            icon="flag"
            title={t('p2.reportPhoto')}
            chevron={false}
            danger
            onPress={() => {
              const id = photoId;
              setPhotoId(null);
              if (id) useUI.getState().openReport({ type: 'photo', id, userId: user.id, nickname: name });
            }}
          />
          <ListRow
            icon="block"
            title={t('p2.block', { name })}
            chevron={false}
            danger
            onPress={() => {
              setPhotoId(null);
              useUI.getState().openBlock({ userId: user.id, nickname: name });
            }}
          />
        </View>
      </Sheet>

      <Compose user={user} visible={compose} onClose={() => setCompose(false)} />
    </Screen>
  );
}

export default function P2OtherProfile() {
  const { t } = useTranslation('profile');
  const { id } = useLocalSearchParams<{ id: string }>();
  const userId = String(id ?? '');
  const online = useOnline();
  const client = useQueryClient();
  const user = useQuery({ queryKey: qk.user(userId), queryFn: () => profileApi.user(userId), enabled: !!userId });
  const gone = user.error instanceof ApiError && (user.error.status === 404 || user.error.code === 'blocked');
  // The server answers 404 for a blocked person: check my block list to offer Unblock.
  const blocks = useQuery({ queryKey: qk.blocks, queryFn: () => settingsApi.blocks(), enabled: gone });
  const slow = useSlow(user.isPending);

  useSocketEvent<{ userId: string; online: boolean; available: boolean; inCall: boolean }>('presence', (p) => {
    if (p?.userId !== userId) return;
    client.setQueryData(qk.user(userId), (old: UserProfile | undefined) => (old ? { ...old, online: p.online, available: p.available, inCall: p.inCall } : old));
  });

  if (user.data && !user.data.relation.blockedByMe) return <Profile user={user.data} />;

  const blockedRow = blocks.data?.items.find((b) => b.user.id === userId);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)' as never));
  return (
    <Screen header={<TopBar back />}>
      {user.data ? (
        <BlockedByMe userId={userId} nickname={user.data.nickname} avatarUrl={user.data.avatar.url} />
      ) : gone ? (
        blocks.isPending ? (
          <Loading />
        ) : blockedRow ? (
          <BlockedByMe userId={userId} nickname={blockedRow.user.nickname} avatarUrl={blockedRow.user.avatar.url} />
        ) : (
          <EmptyState icon="user" title={t('p2.unavailableTitle')} message={t('p2.unavailableBody')} actionLabel={t('common:back')} onAction={back} />
        )
      ) : !online && !user.data ? (
        <ErrorRetry title={t('common:offline')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void user.refetch()} />
      ) : user.isError || slow ? (
        <ErrorRetry title={t('common:error.loadTitle')} message={user.isError ? explain(user.error) : t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void user.refetch()} />
      ) : (
        <Loading />
      )}
    </Screen>
  );
}
