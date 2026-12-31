// K4 Live room. Spec: docs/screens/K4.md. Design: design/screens/light/K4-*.svg
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError } from '@/api/client';
import type { Room, RoomPerson, UserBrief } from '@/api/models';
import { roomsApi, type RoomAction, type RoomChatEvent, type RoomClosedEvent, type RoomGiftEvent, type RoomReactionEvent } from '@/api/rooms';
import { ActionSheet, type SheetAction } from '@/features/chats/ActionSheet';
import { showError } from '@/features/chats/errors';
import { avatarUri, compact, useMyId } from '@/features/chats/format';
import { REACTIONS } from '@/features/chats/stickers';
import { clubKeys, useClub } from '@/features/clubs/data';
import { holdRoom, leaveHeldRoom, releaseHeldRoom, useHeldRoom, type HeldRoom } from '@/features/clubs/heldRoom';
import { can } from '@/features/clubs/permissions';
import { durationText, RoomClosingBanner } from '@/features/clubs/RoomClosing';
import { BarButton, ListenerDot, OpenSeat, setRoomVolume, SpeakerTile } from '@/features/clubs/RoomParts';
import { useOnline } from '@/lib/online';
import { socket, useSocketEvent } from '@/realtime/socket';
import { queryClient, toast, useCall, useConfig, useLimit, useUI } from '@/state';
import { useTheme } from '@/theme';
import { Avatar, Button, Dialog, EmptyState, ErrorRetry, Icon, IconButton, Screen, SectionLabel, Sheet, Skeleton, Tag, Text } from '@/ui';
import { createVoiceSession, type VoiceSession } from '@/voice';

// 'dropped': the server took us out because this phone lost the room's audio; joining again is allowed.
type Phase = 'joining' | 'live' | 'removed' | 'dropped' | 'ended' | 'error' | 'busy';
type Line = { key: string; kind: 'chat' | 'gift'; from: UserBrief; text: string };
type Burst = { key: string; emoji: string; name: string };
const VOLUMES = [0, 0.25, 0.5, 0.75, 1] as const;
let lineSeq = 0;

export default function K4LiveRoom() {
  const { id: rawId } = useLocalSearchParams<{ id: string }>();
  const id = String(rawId ?? '');
  const { c } = useTheme();
  const { t } = useTranslation('clubs');
  const insets = useSafeAreaInsets();
  const online = useOnline();
  const myId = useMyId();
  const features = useConfig().features;
  const maxSpeakers = useLimit('roomSpeakers', 10);
  const maxChat = useLimit('roomChatChars', 200);
  const idleSec = useLimit('roomIdleSec', 3600);
  const maxSec = useLimit('roomMaxSec', 43200);

  const [phase, setPhase] = useState<Phase>(() => (useCall.getState().current ? 'busy' : 'joining'));
  const [room, setRoom] = useState<Room | null>(null);
  const [speaking, setSpeaking] = useState<string[]>([]);
  const [reconnecting, setReconnecting] = useState(false);
  const [audio, setAudio] = useState<'real' | 'failed'>('real');
  const [lines, setLines] = useState<Line[]>([]);
  const [bursts, setBursts] = useState<Burst[]>([]);
  const [draft, setDraft] = useState('');
  const [volume, setVolume] = useState(1);
  const [sheet, setSheet] = useState<'menu' | 'react' | 'gift' | 'volume' | 'hands' | null>(null);
  const [personId, setPersonId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'leave' | 'end' | null>(null);
  const [inviteHidden, setInviteHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  // Why the room ended, when the server said (room.ended).
  const [endReason, setEndReason] = useState<string | null>(null);

  const session = useRef<VoiceSession | null>(null);
  const sessionOffs = useRef<(() => void)[]>([]);
  const alive = useRef(true);
  const left = useRef(false);
  const selfMute = useRef(false);
  const volumeRef = useRef(1);

  const me: RoomPerson | null = useMemo(() => (room ? (room.me ?? [...room.speakers, ...room.listeners].find((p) => p.user.id === myId) ?? null) : null), [room, myId]);
  const club = useClub(room?.clubId ?? '').data;
  const clubRole = club?.myRole ?? null;
  const isSpeaker = me?.role === 'speaker';
  const isMod = !!me?.moderator;
  const mayEnd = isMod || can(clubRole, 'manageRooms');

  const dropSession = useCallback(async () => {
    const old = session.current;
    session.current = null;
    sessionOffs.current.forEach((off) => off());
    sessionOffs.current = [];
    setSpeaking([]);
    try {
      await old?.disconnect();
    } catch {
      // Already closed.
    }
  }, []);

  /** Take a room from the server. Broadcast copies may come without `me`. */
  const applyRoom = useCallback(
    (r: Room) => {
      const mine = r.me ?? [...r.speakers, ...r.listeners].find((p) => p.user.id === myId) ?? null;
      if (!mine?.invited) setInviteHidden(false);
      setRoom((cur) => ({ ...r, me: mine ?? cur?.me ?? null }));
    },
    [myId],
  );

  /** POST join, then (re)connect audio with the fresh token. Listeners always join muted. */
  const join = useCallback(async () => {
    const res = await roomsApi.join(id);
    if (!alive.current) return;
    applyRoom(res.room);
    await dropSession();
    if (!alive.current) return;
    const s = createVoiceSession();
    session.current = s;
    setAudio('real');
    sessionOffs.current = [
      s.on('activeSpeakers', ({ identities }) => setSpeaking(identities)),
      s.on('reconnecting', () => setReconnecting(true)),
      s.on('connected', () => setReconnecting(false)),
    ];
    try {
      await s.connect(res.media.url, res.media.token);
      const mine = res.room.me ?? [...res.room.speakers, ...res.room.listeners].find((p) => p.user.id === myId);
      await s.setMuted(!(mine?.role === 'speaker' && !mine.muted));
      await s.setSpeaker(true).catch(() => {});
      setRoomVolume(s, volumeRef.current);
    } catch {
      if (alive.current && session.current === s) setAudio('failed');
    }
  }, [id, myId, dropSession, applyRoom]);

  const connect = useCallback(() => {
    join().then(
      () => alive.current && setPhase('live'),
      (e) => {
        if (!alive.current) return;
        const code = e instanceof ApiError ? e.code : '';
        if (code === 'removed') setPhase('removed');
        else if (code === 'not_found' || code === 'room_ended' || code === 'conflict') setPhase('ended');
        else {
          if (code && code !== 'network') showError(e);
          setPhase('error');
        }
      },
    );
  }, [join]);
  const retry = () => {
    left.current = false;
    setPhase('joining');
    connect();
  };
  /** The server no longer has us in the room, without a moderator having removed us. */
  const dropped = useCallback(() => {
    left.current = true;
    void dropSession();
    setPhase((p) => (p === 'live' || p === 'joining' ? 'dropped' : p));
  }, [dropSession]);

  // What the mini room bar needs if this screen closes while the room is live.
  const live = useRef<Omit<HeldRoom, 'roomId'> | null>(null);
  useEffect(() => {
    live.current =
      phase === 'live' && room && me
        ? { clubId: room.clubId, title: room.title, clubName: room.clubName, muted: me.muted, canSpeak: me.role === 'speaker' && !me.mutedByModerator, closesAt: room.closesAt ?? null, closeReason: room.closeReason ?? null }
        : null;
  }, [phase, room, me]);

  useEffect(() => {
    alive.current = true;
    left.current = false;
    if (!useCall.getState().current) {
      // Coming back from the mini bar: this screen takes the room over again. Another held room is left.
      const held = useHeldRoom.getState().held;
      const handover = !held ? Promise.resolve() : held.roomId === id ? releaseHeldRoom() : leaveHeldRoom();
      void handover.then(() => alive.current && connect());
    }
    return () => {
      alive.current = false;
      const voice = session.current;
      if (!left.current && live.current && voice) {
        // Closed without leaving (back, or the minimise button): keep listening from the mini room bar.
        session.current = null;
        sessionOffs.current.forEach((off) => off());
        sessionOffs.current = [];
        holdRoom({ roomId: id, ...live.current }, voice);
        return;
      }
      void dropSession();
      if (!left.current) roomsApi.leave(id).catch(() => {});
    };
    // Join once per room.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // ── Realtime ──
  useEffect(() => {
    const sub = () => socket.send('room.subscribe', { roomId: id });
    sub();
    const off = socket.onStatus((s) => {
      if (s !== 'open') return;
      sub();
      roomsApi.get(id).then(
        (r) => {
          if (!alive.current) return;
          if (r.status === 'ended') setPhase('ended');
          // Taken out while this phone was offline (GET fills in `me` for whoever is in the room).
          else if (!r.me && !left.current) dropped();
          else applyRoom(r);
        },
        () => {},
      );
    });
    return () => {
      off();
      socket.send('room.unsubscribe', { roomId: id });
    };
  }, [id, applyRoom, dropped]);
  useSocketEvent<Room>('room.updated', (r) => {
    if (r?.id !== id) return;
    if (r.status === 'ended') setPhase((p) => (p === 'removed' ? p : 'ended'));
    applyRoom(r);
  });
  useSocketEvent<RoomClosedEvent>('room.ended', (e) => {
    if (e?.roomId !== id) return;
    left.current = true;
    void dropSession();
    setEndReason(e.reason);
    setPhase((p) => (p === 'removed' ? p : 'ended'));
    void queryClient.invalidateQueries({ queryKey: clubKeys.all });
  });
  useSocketEvent<RoomClosedEvent>('room.removed', (e) => {
    if (e?.roomId !== id) return;
    if (e.reason === 'disconnected') return dropped();
    left.current = true;
    void dropSession();
    setPhase('removed');
  });
  const pushLine = useCallback((line: Omit<Line, 'key'>) => setLines((cur) => [{ ...line, key: `l${lineSeq++}` }, ...cur].slice(0, 100)), []);
  const recentOwn = useRef<{ text: string; at: number }[]>([]);
  useSocketEvent<RoomChatEvent>('room.chat', (e) => {
    if (e?.roomId !== id || !e.from) return;
    if (e.from.id === myId) {
      // Our own line is already on screen.
      const i = recentOwn.current.findIndex((x) => x.text === e.text && Date.now() - x.at < 8000);
      if (i >= 0) {
        recentOwn.current.splice(i, 1);
        return;
      }
    }
    pushLine({ kind: 'chat', from: e.from, text: e.text });
  });
  const pushBurst = useCallback((emoji: string, name: string) => {
    const key = `b${lineSeq++}`;
    setBursts((cur) => [...cur.slice(-5), { key, emoji, name }]);
    setTimeout(() => alive.current && setBursts((cur) => cur.filter((b) => b.key !== key)), 2600);
  }, []);
  useSocketEvent<RoomReactionEvent>('room.reaction', (e) => {
    if (e?.roomId !== id || !e.from || e.from.id === myId) return;
    pushBurst(e.emoji, e.from.nickname);
  });
  useSocketEvent<RoomGiftEvent>('room.gift', (e) => {
    if (!e?.from || (e.roomId && e.roomId !== id)) return;
    const to = room ? [...room.speakers, ...room.listeners].find((p) => p.user.id === e.toUserId)?.user.nickname : undefined;
    pushLine({ kind: 'gift', from: e.from, text: to ? t('room.giftLine', { from: e.from.nickname, to }) : t('room.giftLineNoName', { from: e.from.nickname }) });
  });

  // ── React to my own role and mute changes ──
  const prev = useRef<{ role: RoomPerson['role']; muted: boolean } | null>(null);
  useEffect(() => {
    if (!me || phase !== 'live') return;
    const before = prev.current;
    prev.current = { role: me.role, muted: me.muted };
    if (!before) return;
    if (before.role === 'listener' && me.role === 'speaker') {
      // A speaker needs a token that may publish audio: join again for a fresh one.
      toast(t('room.nowSpeaker'), 'success');
      join().catch(() => setAudio('failed'));
      return;
    }
    if (before.role === 'speaker' && me.role === 'listener') {
      void session.current?.setMuted(true).catch(() => {});
      toast(t('room.nowListener'));
      return;
    }
    if (before.muted !== me.muted && me.role === 'speaker') {
      void session.current?.setMuted(me.muted).catch(() => {});
      if (me.muted && !selfMute.current) toast(t('room.mutedByMod'));
      selfMute.current = false;
    }
  }, [me, phase, join, t]);

  // A countdown reached zero (no moderator, no microphone, or the time limit): ask what happened, in
  // case the room.ended event was missed. A room that is still open comes back with its new closing time.
  const closingDue = () => {
    roomsApi.get(id).then(
      (r) => alive.current && (r.status === 'ended' ? setPhase('ended') : applyRoom(r)),
      () => alive.current && setPhase('ended'),
    );
  };

  // ── Actions ──
  const act = useCallback(
    async (action: RoomAction, userId?: string) => {
      setBusy(true);
      try {
        const next = await roomsApi.action(id, action, userId);
        if (alive.current && next && typeof next === 'object') applyRoom(next);
        return true;
      } catch (e) {
        showError(e, { plus: false });
        return false;
      } finally {
        if (alive.current) setBusy(false);
      }
    },
    [id, applyRoom],
  );
  const toggleMute = () => {
    if (!me) return;
    // A moderator's mute is theirs to lift (K4): say so instead of sending a request the server refuses.
    if (me.muted && me.mutedByModerator) return toast(t('room.mutedByMod'));
    selfMute.current = true;
    void session.current?.setMuted(!me.muted).catch(() => {});
    void act(me.muted ? 'unmute' : 'mute');
  };
  const leave = async () => {
    setConfirm(null);
    left.current = true;
    roomsApi.leave(id).catch(() => {});
    await dropSession();
    void queryClient.invalidateQueries({ queryKey: clubKeys.all });
    if (router.canGoBack()) router.back();
    else router.replace('/clubs');
  };
  const askLeave = () => {
    const mods = room ? [...room.speakers, ...room.listeners].filter((p) => p.moderator) : [];
    if (isMod && mods.length <= 1 && room?.status === 'live') setConfirm('leave');
    else void leave();
  };
  const endRoom = async () => {
    setConfirm(null);
    if (await act('end')) {
      left.current = true;
      await dropSession();
      setPhase('ended');
    }
  };
  const sendChat = () => {
    const text = draft.trim();
    if (!text || !me) return;
    setDraft('');
    recentOwn.current.push({ text, at: Date.now() });
    pushLine({ kind: 'chat', from: me.user, text });
    roomsApi.chat(id, text).catch((e) => showError(e, { plus: false }));
  };
  const sendReaction = (emoji: string) => {
    setSheet(null);
    pushBurst(emoji, t('room.you'));
    roomsApi.react(id, emoji).catch(() => {});
  };
  const changeVolume = (v: number) => {
    setVolume(v);
    volumeRef.current = v;
    if (!setRoomVolume(session.current, v)) void session.current?.setSpeaker(v > 0).catch(() => {});
  };
  const gift = (u: UserBrief) => useUI.getState().openGift({ userId: u.id, nickname: u.nickname, context: 'room', contextId: id });

  // ── States without a room ──
  const backToClub = () => {
    if (room?.clubId) router.replace(`/club/${room.clubId}`);
    else if (router.canGoBack()) router.back();
    else router.replace('/clubs');
  };
  const plainHeader = (
    <View style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 }}>
      <IconButton icon="down" label={t('common:close')} onPress={backToClub} />
    </View>
  );
  if (phase !== 'live' || !room || !me) {
    return (
      <Screen header={plainHeader}>
        {phase === 'removed' ? (
          <EmptyState icon="block" title={t('room.removedTitle')} message={t('room.removed')} actionLabel={t('room.backToClub')} onAction={backToClub} />
        ) : phase === 'dropped' ? (
          <EmptyState icon="warn" title={t('room.droppedTitle')} message={t('room.dropped')} actionLabel={t('room.joinAgain')} onAction={retry} />
        ) : phase === 'ended' ? (
          <EmptyState
            icon="speaker"
            title={t('room.endedTitle')}
            message={endReason === 'inactive' ? t('room.endedInactive', { duration: durationText(t, idleSec) }) : endReason === 'max_duration' ? t('room.endedMax', { duration: durationText(t, maxSec) }) : t('room.ended')}
            actionLabel={t('room.backToClub')}
            onAction={backToClub}
          />
        ) : phase === 'busy' ? (
          <EmptyState icon="phone" title={t('room.inCallTitle')} message={t('room.inCall')} actionLabel={t('common:back')} onAction={backToClub} />
        ) : phase === 'error' ? (
          <ErrorRetry title={t('room.joinFailedTitle')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={retry} />
        ) : (
          <View style={{ padding: 20, gap: 18 }} accessible accessibilityLabel={t('room.joining')}>
            <Skeleton width="55%" height={22} />
            <View style={{ flexDirection: 'row', gap: 22 }}>
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} width={60} height={60} radius={30} />
              ))}
            </View>
            <Skeleton height={180} radius={22} />
            <Text color="ink2" align="center">
              {t('room.joining')}
            </Text>
          </View>
        )}
      </Screen>
    );
  }

  // ── Live room ──
  const people = [...room.speakers, ...room.listeners];
  const hands = room.listeners.filter((p) => p.handRaised);
  const shownListeners = room.listeners.slice(0, 30);
  const hiddenListeners = Math.max(0, room.listenerCount - shownListeners.length);
  const person = personId ? (people.find((p) => p.user.id === personId) ?? null) : null;
  const invited = me.invited && me.role === 'listener' && !inviteHidden;

  let status: { icon: 'mic' | 'micoff' | 'hand' | 'speaker' | 'warn' | 'clock'; text: string; tone: 'good' | 'ink2' | 'danger' | 'accent' };
  if (!online || reconnecting) status = { icon: 'warn', text: t('room.reconnecting'), tone: 'accent' };
  else if (audio === 'failed') status = { icon: 'warn', text: t('room.audioFailed'), tone: 'danger' };
  else if (isSpeaker) status = me.muted ? { icon: 'micoff', text: me.mutedByModerator ? t('room.stateMutedByMod') : t('room.stateMuted'), tone: 'ink2' } : { icon: 'mic', text: t('room.stateSpeaking'), tone: 'good' };
  else if (me.handRaised) status = { icon: 'hand', text: t('room.stateHandRaised'), tone: 'ink2' };
  else status = { icon: 'speaker', text: volume === 0 ? t('room.stateSilent') : t('room.stateListening'), tone: 'ink2' };
  const statusColor = status.tone === 'good' ? c.goodInk : status.tone === 'danger' ? c.dangerInk : status.tone === 'accent' ? c.accentInk : c.ink2;

  const personActions: SheetAction[] = person
    ? person.user.id === me.user.id
      ? [
          isSpeaker && { key: 'mute', icon: me.muted ? 'mic' : 'micoff', label: me.muted ? t('room.unmute') : t('room.mute'), onPress: toggleMute },
          isSpeaker && { key: 'down', icon: 'users', label: t('room.moveMeToListeners'), onPress: () => void act('to_listener') },
          !isSpeaker && { key: 'hand', icon: 'hand', label: me.handRaised ? t('room.lowerHand') : t('room.raiseHand'), onPress: () => void act(me.handRaised ? 'lower_hand' : 'raise_hand') },
        ]
      : [
          { key: 'profile', icon: 'user', label: t('room.viewProfile'), onPress: () => router.push(`/user/${person.user.id}`) },
          features?.money !== false && { key: 'gift', icon: 'gift', label: t('room.sendGift'), onPress: () => gift(person.user) },
          isMod && person.role === 'listener' && person.handRaised && { key: 'accept', icon: 'check', label: t('room.acceptHand'), onPress: () => void act('accept_hand', person.user.id) },
          isMod && person.role === 'listener' && person.handRaised && { key: 'reject', icon: 'close', label: t('room.rejectHand'), onPress: () => void act('reject_hand', person.user.id) },
          isMod && person.role === 'listener' && !person.handRaised && { key: 'invite', icon: 'mic', label: person.invited ? t('room.invitedAlready') : t('room.inviteToSpeak'), disabled: person.invited, onPress: () => void act('invite', person.user.id).then((ok) => ok && toast(t('room.inviteSent', { name: person.user.nickname }), 'success')) },
          isMod && person.role === 'speaker' && !person.muted && { key: 'muteUser', icon: 'micoff', label: t('room.muteSpeaker'), onPress: () => void act('mute_user', person.user.id) },
          isMod && person.role === 'speaker' && !!person.mutedByModerator && { key: 'unmuteUser', icon: 'mic', label: t('room.allowSpeak'), onPress: () => void act('unmute_user', person.user.id) },
          isMod && person.role === 'speaker' && { key: 'move', icon: 'users', label: t('room.moveToListeners'), onPress: () => void act('move_to_listeners', person.user.id) },
          isMod && !person.moderator && { key: 'mod', icon: 'crown', label: t('room.makeModerator'), onPress: () => void act('make_moderator', person.user.id) },
          (isMod || can(clubRole, 'removeRoomModerator')) && person.moderator && { key: 'unmod', icon: 'crown', label: t('room.removeModerator'), onPress: () => void act('remove_moderator', person.user.id) },
          isMod && { key: 'remove', icon: 'logout', label: t('room.removeFromRoom'), sub: t('room.removeHint'), danger: true, onPress: () => void act('remove', person.user.id) },
          { key: 'report', icon: 'flag', label: t('common:report'), danger: true, onPress: () => useUI.getState().openReport({ type: 'profile', id: person.user.id, userId: person.user.id, nickname: person.user.nickname }) },
          { key: 'block', icon: 'block', label: t('common:block'), danger: true, onPress: () => useUI.getState().openBlock({ userId: person.user.id, nickname: person.user.nickname }) },
        ]
    : [];

  const header = (
    <View>
      <View style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingLeft: 4, paddingRight: 6, gap: 2 }}>
        <IconButton icon="down" label={t('room.minimise')} onPress={backToClub} />
        <View style={{ flex: 1 }}>
          <Text variant="caption" color="ink2" numberOfLines={1}>
            {room.clubName}
          </Text>
          <Text size={17} weight="black" numberOfLines={1} accessibilityRole="header">
            {room.title}
          </Text>
        </View>
        <Tag label={t('live.badge')} tone="danger" style={{ alignSelf: 'center', transform: [{ rotate: '-2deg' }] }} />
        <IconButton icon="more" label={t('common:more')} onPress={() => setSheet('menu')} />
      </View>
      <RoomClosingBanner closesAt={room.closesAt ?? (room.status === 'ending' ? room.endsAt : null)} reason={room.closeReason ?? (room.status === 'ending' ? 'no_moderator' : null)} onDue={closingDue} />
      {invited ? (
        <View accessibilityRole="alert" style={{ marginHorizontal: 16, marginBottom: 6, borderRadius: 16, backgroundColor: c.primarySoft, padding: 12, gap: 10 }}>
          <Text variant="label" style={{ color: c.primaryText }}>
            {t('room.invited')}
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button label={t('room.acceptInvite')} icon="mic" height={36} onPress={() => void act('accept_invite')} disabled={busy || !online} />
            <Button label={t('common:notNow')} kind="outline" height={36} onPress={() => setInviteHidden(true)} />
          </View>
        </View>
      ) : null}
      <View accessible accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 20, paddingBottom: 6 }}>
        <Icon name={status.icon} size={14} color={statusColor} />
        <Text variant="caption" weight="semibold" style={{ color: statusColor, flex: 1 }}>
          {status.text}
        </Text>
      </View>
    </View>
  );

  return (
    <Screen edges={['top']} header={header}>
      <View style={{ maxHeight: '46%' }}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 8 }}>
          <SectionLabel style={{ marginHorizontal: 20, marginTop: 4 }}>{t('room.speakers', { count: room.speakers.length, max: maxSpeakers })}</SectionLabel>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12 }}>
            {room.speakers.map((p) => (
              <SpeakerTile key={p.user.id} person={p} me={p.user.id === me.user.id} speaking={speaking.includes(p.user.id)} onPress={() => setPersonId(p.user.id)} />
            ))}
            {room.speakers.length < maxSpeakers ? <OpenSeat disabled={isSpeaker || busy} onPress={() => (isMod ? setSheet('hands') : void act(me.handRaised ? 'lower_hand' : 'raise_hand'))} /> : null}
          </View>
          <SectionLabel
            style={{ marginHorizontal: 20, marginTop: 10 }}
            right={
              hands.length > 0 ? (
                <Pressable onPress={isMod ? () => setSheet('hands') : undefined} disabled={!isMod} hitSlop={12} accessibilityRole={isMod ? 'button' : 'text'} accessibilityLabel={t('room.handsRaised', { count: hands.length })} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Icon name="hand" size={16} color={c.primaryText} />
                  <Text variant="label" color="primaryText">
                    {t('room.handsRaised', { count: hands.length })}
                  </Text>
                </Pressable>
              ) : undefined
            }>
            {t('room.listeners', { count: room.listenerCount, shown: compact(room.listenerCount) })}
          </SectionLabel>
          {room.listenerCount === 0 ? (
            <Text variant="caption" color="ink2" style={{ marginHorizontal: 20 }}>
              {t('room.noListeners')}
            </Text>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, alignItems: 'center' }}>
              {shownListeners.map((p) => (
                <ListenerDot key={p.user.id} person={p} me={p.user.id === me.user.id} onPress={() => setPersonId(p.user.id)} />
              ))}
              {hiddenListeners > 0 ? (
                <View accessible accessibilityLabel={t('room.moreListeners', { count: hiddenListeners })} style={{ minWidth: 36, height: 36, borderRadius: 18, paddingHorizontal: 6, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center', marginLeft: 4 }}>
                  <Text variant="micro" weight="bold" color="ink2">
                    +{compact(hiddenListeners)}
                  </Text>
                </View>
              ) : null}
            </ScrollView>
          )}
        </ScrollView>
      </View>

      {/* Live chat */}
      <View style={{ flex: 1, minHeight: 120, marginHorizontal: 16, marginTop: 4, marginBottom: 10, borderRadius: 22, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface, overflow: 'hidden' }}>
        <FlatList
          data={lines}
          inverted
          keyExtractor={(l) => l.key}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 12, gap: 10, flexGrow: 1 }}
          ListEmptyComponent={
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', transform: [{ scaleY: -1 }] }}>
              <Text variant="caption" color="ink3" align="center">
                {t('room.chatEmpty')}
              </Text>
            </View>
          }
          renderItem={({ item }) =>
            item.kind === 'gift' ? (
              <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 30, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 15, backgroundColor: c.accentSoft }}>
                <Icon name="gift" size={16} color={c.accentInk} />
                <Text size={12.5} weight="semibold" style={{ color: c.accentInk, flexShrink: 1 }}>
                  {item.text}
                </Text>
              </View>
            ) : (
              <Pressable onPress={() => setPersonId(item.from.id)} onLongPress={item.from.id === me.user.id ? undefined : () => useUI.getState().openReport({ type: 'room', id, userId: item.from.id, nickname: item.from.nickname })} accessibilityRole="button" accessibilityLabel={`${item.from.nickname}: ${item.text}`} accessibilityHint={t('room.chatLineHint')} style={{ flexDirection: 'row', gap: 8 }}>
                <Avatar name={item.from.nickname} uri={avatarUri(item.from)} size={22} />
                <Text size={13} style={{ flex: 1, lineHeight: 19 }}>
                  <Text size={13} weight="bold" color="ink2">
                    {item.from.id === me.user.id ? t('room.you') : item.from.nickname}
                    {'  '}
                  </Text>
                  {item.text}
                </Text>
              </Pressable>
            )
          }
        />
        {bursts.length ? (
          <View pointerEvents="none" style={{ position: 'absolute', top: 8, right: 8, alignItems: 'flex-end', gap: 4 }}>
            {bursts.map((b) => (
              <View key={b.key} accessible accessibilityLiveRegion="polite" accessibilityLabel={t('room.reactedA11y', { name: b.name, emoji: b.emoji })} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 28, paddingHorizontal: 9, borderRadius: 14, backgroundColor: c.surface2, transform: [{ rotate: '-2deg' }] }}>
                <Text size={15} allowFontScaling={false}>
                  {b.emoji}
                </Text>
                <Text variant="micro" weight="semibold" color="ink2" numberOfLines={1} style={{ maxWidth: 90 }}>
                  {b.name}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingBottom: 10 }}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            editable={online}
            maxLength={maxChat}
            placeholder={t('room.chatPlaceholder')}
            placeholderTextColor={c.ink3}
            selectionColor={c.primary}
            accessibilityLabel={t('room.chatPlaceholder')}
            returnKeyType="send"
            onSubmitEditing={sendChat}
            submitBehavior="submit"
            maxFontSizeMultiplier={2}
            style={{ flex: 1, minHeight: 44, borderRadius: 22, backgroundColor: c.surface2, paddingHorizontal: 16, color: c.ink, fontSize: 14 }}
          />
          <IconButton icon="send" label={t('common:send')} onPress={sendChat} disabled={!draft.trim() || !online} bg={c.primarySoft} color={c.primaryText} size={20} />
        </View>
      </View>

      {/* Bottom bar */}
      <View style={{ flexDirection: 'row', backgroundColor: c.surface, borderTopWidth: 1, borderTopColor: c.line, paddingTop: 14, paddingHorizontal: 6, paddingBottom: insets.bottom + 12 }}>
        <BarButton icon={isSpeaker && me.muted ? 'micoff' : 'mic'} label={isSpeaker && me.muted ? t('room.unmute') : t('room.mute')} state={isSpeaker && !me.muted ? 'on' : 'idle'} disabled={!isSpeaker || busy} onPress={toggleMute} a11y={isSpeaker ? undefined : t('room.muteListenerA11y')} />
        <BarButton icon="hand" label={me.handRaised ? t('room.lowerHand') : t('room.raiseHand')} state={me.handRaised ? 'active' : 'idle'} disabled={isSpeaker || busy || !online} onPress={() => void act(me.handRaised ? 'lower_hand' : 'raise_hand')} />
        <BarButton icon="smile" label={t('room.react')} onPress={() => setSheet('react')} disabled={!online} />
        {features?.money === false ? null : <BarButton icon="gift" label={t('room.gift')} onPress={() => setSheet('gift')} disabled={!online} />}
        <BarButton icon="speaker" label={t('room.volume')} state={volume === 0 ? 'active' : 'idle'} onPress={() => setSheet('volume')} a11y={t('room.volumeA11y', { percent: Math.round(volume * 100) })} />
        <BarButton icon="logout" label={t('room.leave')} state="danger" onPress={askLeave} />
      </View>

      {/* Menus */}
      <ActionSheet
        visible={sheet === 'menu'}
        onClose={() => setSheet(null)}
        title={room.title}
        actions={[
          { key: 'club', icon: 'users', label: t('room.openClub'), sub: t('room.openClubHint'), onPress: askLeave },
          isSpeaker && { key: 'down', icon: 'users', label: t('room.moveMeToListeners'), onPress: () => void act('to_listener') },
          { key: 'report', icon: 'flag', label: t('room.report'), danger: true, onPress: () => useUI.getState().openReport({ type: 'room', id, nickname: room.title }) },
          mayEnd && { key: 'end', icon: 'phoneend', label: t('room.endForAll'), danger: true, onPress: () => setConfirm('end') },
        ]}
      />
      <ActionSheet
        visible={!!person}
        onClose={() => setPersonId(null)}
        header={
          person ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Avatar name={person.user.nickname} uri={avatarUri(person.user)} size={48} />
              <View style={{ flex: 1 }}>
                <Text variant="heading" numberOfLines={1}>
                  {person.user.nickname}
                </Text>
                <Text variant="caption" color="ink2">
                  {[person.role === 'speaker' ? t('room.speaker') : t('room.listener'), person.moderator ? t('room.moderator') : '', person.muted && person.role === 'speaker' ? (person.mutedByModerator ? t('room.mutedByModA11y') : t('room.mutedA11y')) : ''].filter(Boolean).join(' · ')}
                </Text>
              </View>
            </View>
          ) : null
        }
        actions={personActions}
      />
      <Sheet visible={sheet === 'react'} onClose={() => setSheet(null)} title={t('room.react')}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingBottom: 8 }}>
          {REACTIONS.map((e) => (
            <Pressable key={e} onPress={() => sendReaction(e)} accessibilityRole="button" accessibilityLabel={t('room.reactWith', { emoji: e })} style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
              <Text size={24} allowFontScaling={false}>
                {e}
              </Text>
            </Pressable>
          ))}
        </View>
      </Sheet>
      <Sheet visible={sheet === 'gift'} onClose={() => setSheet(null)} title={t('room.giftTitle')}>
        {room.speakers.filter((p) => p.user.id !== me.user.id).length === 0 ? (
          <Text color="ink2" style={{ paddingBottom: 12 }}>
            {t('room.giftNobody')}
          </Text>
        ) : (
          <View style={{ gap: 4, paddingBottom: 8 }}>
            {room.speakers
              .filter((p) => p.user.id !== me.user.id)
              .map((p) => (
                <Pressable
                  key={p.user.id}
                  onPress={() => {
                    setSheet(null);
                    gift(p.user);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t('room.giftTo', { name: p.user.nickname })}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 }}>
                  <Avatar name={p.user.nickname} uri={avatarUri(p.user)} size={40} />
                  <Text weight="medium" style={{ flex: 1 }} numberOfLines={1}>
                    {p.user.nickname}
                  </Text>
                  <Icon name="gift" size={20} color={c.accentInk} />
                </Pressable>
              ))}
          </View>
        )}
      </Sheet>
      <Sheet visible={sheet === 'volume'} onClose={() => setSheet(null)} title={t('room.volume')}>
        <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 8, paddingBottom: 8 }}>
          {VOLUMES.map((v) => {
            const on = volume === v;
            return (
              <Pressable key={v} onPress={() => changeVolume(v)} accessibilityRole="radio" accessibilityLabel={v === 0 ? t('room.volumeOff') : t('room.volumePercent', { percent: v * 100 })} accessibilityState={{ selected: on }} style={{ flex: 1, minHeight: 56, borderRadius: 18, borderWidth: on ? 1.5 : 1, borderColor: on ? c.primary : c.line, backgroundColor: on ? c.primarySoft : c.surface, alignItems: 'center', justifyContent: 'center', gap: 2 }}>
                <Icon name={v === 0 ? 'micoff' : 'speaker'} size={18} color={on ? c.primaryText : c.ink2} />
                <Text variant="micro" weight={on ? 'bold' : 'medium'} color={on ? 'primaryText' : 'ink2'}>
                  {v === 0 ? t('common:off') : `${v * 100}%`}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text variant="caption" color="ink2" style={{ paddingBottom: 8 }}>
          {t('room.volumeNote')}
        </Text>
      </Sheet>
      <Sheet visible={sheet === 'hands'} onClose={() => setSheet(null)} title={t('room.handsTitle')}>
        {hands.length === 0 ? (
          <Text color="ink2" style={{ paddingBottom: 12 }}>
            {t('room.handsEmpty')}
          </Text>
        ) : (
          <View style={{ gap: 12, paddingBottom: 8 }}>
            {hands.map((p) => (
              <View key={p.user.id} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
                <Avatar name={p.user.nickname} uri={avatarUri(p.user)} size={40} />
                <Text weight="medium" style={{ flex: 1, minWidth: 80 }} numberOfLines={1}>
                  {p.user.nickname}
                </Text>
                <Button label={t('room.rejectShort')} kind="outline" height={36} disabled={busy} onPress={() => void act('reject_hand', p.user.id)} accessibilityLabel={t('room.rejectHandOf', { name: p.user.nickname })} />
                <Button label={t('room.acceptShort')} height={36} disabled={busy} onPress={() => void act('accept_hand', p.user.id)} accessibilityLabel={t('room.acceptHandOf', { name: p.user.nickname })} />
              </View>
            ))}
          </View>
        )}
      </Sheet>
      <Dialog
        visible={confirm === 'leave'}
        onClose={() => setConfirm(null)}
        title={t('room.lastModTitle')}
        message={t('room.lastMod')}
        actions={
          <>
            <Button label={t('room.stay')} kind="outline" onPress={() => setConfirm(null)} />
            <Button label={t('room.leaveAnyway')} kind="ghost" onPress={() => void leave()} />
            <Button label={t('room.endForAll')} kind="dangerSoft" icon="phoneend" onPress={() => void endRoom()} />
          </>
        }
      />
      <Dialog
        visible={confirm === 'end'}
        onClose={() => setConfirm(null)}
        title={t('room.endTitle')}
        message={t('room.endMessage')}
        actions={
          <>
            <Button label={t('room.endForAll')} kind="danger" icon="phoneend" onPress={() => void endRoom()} />
            <Button label={t('common:cancel')} kind="ghost" onPress={() => setConfirm(null)} />
          </>
        }
      />
    </Screen>
  );
}
