// C4 Voice call (+ C5 video, C6 games). Spec: docs/screens/C4.md. Design: design/screens/dark/C4-voice-call.svg
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, Linking, View } from 'react-native';

import { callsApi } from '@/api/calls';
import { errorMessage } from '@/api/client';
import { afterCall, answerVideo, clearEnded, closeVideoPreview, end, endAndReport, openVideoPreview, requestVideo, setChatOpen, stopVideo, toggleMute, toggleSpeaker } from '@/features/calls/callManager';
import { CallChatSheet } from '@/features/calls/CallChatSheet';
import { CameraPreview, type PreviewState } from '@/features/calls/CameraPreview';
import { GamesSheet } from '@/features/calls/GamesSheet';
import { GlassCard, GlassControl, GlassPill } from '@/features/calls/parts';
import { useCallUI } from '@/features/calls/store';
import { avatarUri, clock, haptic, myId, useNow } from '@/features/calls/util';
import { VideoStage } from '@/features/calls/VideoStage';
import { useOnline } from '@/lib/online';
import { useConfig } from '@/state/auth';
import { useCall } from '@/state/call';
import { toast, useUI } from '@/state/ui';
import { useTheme } from '@/theme';
import { Avatar, Button, Dialog, Icon, IconButton, RatingText, Screen, Sheet, Text } from '@/ui';
import { useNames } from '@/features/onboarding/useMeta';

function leave() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export default function C4VoiceCall() {
  const { t } = useTranslation('calls');
  const names = useNames();
  const { c, night } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const online = useOnline();
  const features = useConfig().features;
  const current = useCall((s) => s.current);
  // A call carried by a WebView (Expo Go) is voice only, and the system picks its audio route:
  // controls that could not do anything are left out.
  const fullMedia = useCall((s) => s.session?.kind !== 'webview');
  const liveCall = useCallUI((s) => (s.call?.id === id && s.phase === 'active' ? s.call : null));
  const ended = useCallUI((s) => (s.ended?.call.id === id ? s.ended : null));
  const peerSpeaking = useCallUI((s) => s.peerSpeaking);
  const weak = useCallUI((s) => s.weak);
  const reconnecting = useCallUI((s) => s.reconnecting);
  const held = useCallUI((s) => s.held);
  const peerHeld = useCallUI((s) => s.peerHeld);
  const reconnectUntil = useCallUI((s) => s.reconnectUntil);
  const video = useCallUI((s) => s.video);
  const game = useCallUI((s) => s.game);
  const unread = useCallUI((s) => s.unread);
  const [menu, setMenu] = useState(false);
  const [gamesOpen, setGamesOpen] = useState(() => {
    const g = useCallUI.getState().game;
    return g?.status === 'invited' && g.invitedBy !== myId(); // invited while the call was minimised
  });
  const [faving, setFaving] = useState(false);
  const [preview, setPreview] = useState<PreviewState>('starting');
  const [ending, setEnding] = useState(false);
  const left = useRef(false);
  const now = useNow(1000, !!liveCall);

  const call = liveCall ?? ended?.call ?? null;
  const peer = call?.peer ?? null;
  const name = peer?.nickname ?? t('common:unavailableUser');
  const seconds = ended ? ended.call.durationSec : current ? (now - current.startedAt) / 1000 : 0;
  const time = clock(seconds);
  const muted = !!current?.muted;
  const speaker = !!current?.speaker;

  // While this screen is up it owns the end-of-call navigation; the mini bar hides.
  useEffect(() => {
    useCallUI.setState({ screenMounted: true });
    useCall.getState().update({ minimised: false });
    return () => {
      useCallUI.setState({ screenMounted: false });
      clearEnded();
    };
  }, []);

  // No call behind this route (opened from a stale link, or just reported and left): go back.
  useEffect(() => {
    if (call || left.current) return;
    left.current = true;
    leave();
  }, [call]);

  // The call is over: say why when the other side or a moderator ended it, then move on to C7.
  useEffect(() => {
    if (!ended || left.current) return;
    const go = () => {
      if (left.current) return;
      left.current = true;
      afterCall(ended.call, 'replace');
    };
    if (ended.by === 'me') {
      go();
      return;
    }
    const timer = setTimeout(go, ended.by === 'moderation' ? 3500 : 2200);
    return () => clearTimeout(timer);
  }, [ended]);

  const minimise = () => {
    useCall.getState().update({ minimised: true });
    leave();
  };

  // Android back minimises: it never hangs up by accident.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (useCallUI.getState().phase === 'active') useCall.getState().update({ minimised: true });
      leave();
      return true;
    });
    return () => sub.remove();
  }, []);

  // An invite from the other person opens the games sheet.
  useEffect(
    () =>
      useCallUI.subscribe((s, prev) => {
        if (s.game?.status === 'invited' && s.game.invitedBy !== myId() && prev.game?.status !== 'invited') setGamesOpen(true);
      }),
    [],
  );

  if (!call) return <Screen bg="night">{null}</Screen>;

  const hangUp = () => {
    if (ending) return;
    setEnding(true);
    void end('hangup');
  };

  const addFave = async () => {
    if (!peer || faving) return;
    setFaving(true);
    try {
      await callsApi.addFave(peer.id);
      const s = useCallUI.getState();
      if (s.call?.id === call.id) useCallUI.setState({ call: { ...s.call, peerIsFave: true } });
      haptic('success');
      toast(t('call.faveAdded', { name }), 'success');
    } catch (e) {
      toast(errorMessage(e, t('common:error.generic')), 'error');
    } finally {
      setFaving(false);
    }
  };

  const reportMenu = (
    <Dialog
      visible={menu}
      onClose={() => setMenu(false)}
      title={t('call.reportTitle', { name })}
      message={t('call.reportMessage')}
      actions={
        <>
          <Button
            label={t('call.reportAndLeave')}
            icon="flag"
            kind="danger"
            onPress={() => {
              setMenu(false);
              void endAndReport();
            }}
          />
          {peer ? (
            <Button
              label={t('call.blockName', { name })}
              icon="block"
              kind="dangerSoft"
              onPress={() => {
                setMenu(false);
                // Blocking ends the call on the server; hang up here too so audio stops at once.
                useUI.getState().openBlock({ userId: peer.id, nickname: peer.nickname, onBlocked: () => void end('hangup') });
              }}
            />
          ) : null}
          <Button label={t('common:cancel')} kind="ghost" onPress={() => setMenu(false)} />
        </>
      }
    />
  );

  const videoConsent = (
    <Dialog
      visible={video === 'incoming' && !ended}
      title={t('video.incomingTitle', { name })}
      message={t('video.incomingMessage')}
      top={
        <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="video" size={30} color="primaryText" />
        </View>
      }
      actions={
        <>
          <Button label={t('common:accept')} icon="video" onPress={() => void answerVideo(true)} disabled={!online} />
          <Button label={t('video.stayOnVoice')} kind="outline" onPress={() => void answerVideo(false)} />
        </>
      }
    />
  );

  const videoPreview = (
    <Sheet
      visible={(video === 'preview' || video === 'asking') && !ended}
      onClose={() => (video === 'asking' ? void stopVideo() : closeVideoPreview())}
      title={video === 'asking' ? t('video.askingTitle', { name }) : t('video.previewTitle')}
      contentStyle={{ gap: 14 }}>
      {video === 'preview' ? (
        <>
          <CameraPreview onState={setPreview} style={{ height: 240, borderRadius: 22, backgroundColor: c.surface2 }}>
            <Icon name={preview === 'blocked' ? 'lock' : 'camera'} size={36} color="ink3" />
          </CameraPreview>
          <Text color="ink2" align="center">
            {preview === 'blocked' ? t('video.cameraBlocked') : preview === 'unavailable' ? t('video.previewUnavailable') : t('video.previewNote', { name })}
          </Text>
          {preview === 'blocked' ? <Button label={t('connecting.openSettings')} icon="settings" kind="soft" onPress={() => void Linking.openSettings().catch(() => {})} /> : null}
          <Button label={t('video.ask', { name })} icon="video" onPress={() => void requestVideo()} disabled={!online || preview === 'blocked'} />
          <Button label={t('video.stayOnVoice')} kind="outline" onPress={closeVideoPreview} />
        </>
      ) : (
        <>
          <Text color="ink2" align="center" accessibilityLiveRegion="polite">
            {t('video.askingMessage', { name })}
          </Text>
          <Button label={t('common:cancel')} kind="outline" onPress={() => void stopVideo()} />
        </>
      )}
    </Sheet>
  );

  const overlays = (
    <>
      {reportMenu}
      {videoConsent}
      {videoPreview}
      {features?.games !== false ? <GamesSheet visible={gamesOpen && !ended} onClose={() => setGamesOpen(false)} peerName={name} /> : null}
      <CallChatSheet peerName={name} />
    </>
  );

  if (video === 'on' && !ended) {
    return (
      <View style={{ flex: 1, backgroundColor: night.bottom }}>
        <StatusBar style="light" />
        <LinearGradient colors={[night.top, night.bottom]} style={{ position: 'absolute', inset: 0 }} />
        <VideoStage call={call} time={time} onMinimise={minimise} onReport={() => setMenu(true)} />
        {overlays}
      </View>
    );
  }

  const status = reconnecting
    ? t('call.reconnectingIn', { count: Math.max(0, Math.ceil(((reconnectUntil ?? now) - now) / 1000)) })
    : held
      ? t('call.onHold')
      : peerHeld
      ? t('call.peerOnHold', { name })
      : weak === 'me'
      ? t('call.weakMe')
      : weak === 'peer'
        ? t('call.weakPeer', { name })
        : null;

  const header = (
    <View style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingLeft: 4, paddingRight: 20 }}>
      {ended ? <View style={{ width: 16 }} /> : <IconButton icon="down" label={t('call.minimise')} onPress={minimise} color={night.ink} />}
      <Text weight="semibold" size={16} style={{ flex: 1, color: night.ink }} numberOfLines={1} accessibilityRole="header">
        {t('call.voiceCall')}
      </Text>
      {ended ? null : <GlassPill icon="flag" label={t('common:report')} onPress={() => setMenu(true)} />}
    </View>
  );

  const footer = ended ? undefined : (
    <View style={{ gap: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <GlassControl icon={muted ? 'micoff' : 'mic'} label={muted ? t('call.unmute') : t('call.mute')} on={muted} onPress={toggleMute} />
        {fullMedia ? <GlassControl icon="speaker" label={t('call.speaker')} a11yLabel={speaker ? t('call.speakerOffA11y') : t('call.speakerOnA11y')} on={speaker} onPress={toggleSpeaker} /> : null}
        {fullMedia && features?.video !== false ? <GlassControl icon="video" label={t('call.video')} onPress={openVideoPreview} disabled={reconnecting} /> : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        {features?.games !== false ? <GlassControl icon="game" label={t('call.games')} on={!!game} onPress={() => setGamesOpen(true)} /> : null}
        {features?.money !== false && peer ? <GlassControl icon="gift" label={t('call.gift')} onPress={() => useUI.getState().openGift({ userId: peer.id, nickname: peer.nickname, context: 'call', contextId: call.id })} /> : null}
        <GlassControl icon="chat" label={t('call.chat')} badge={unread} a11yLabel={unread ? t('call.chatUnreadA11y', { count: unread }) : t('call.chat')} onPress={() => setChatOpen(true)} />
      </View>
      <Button label={t('call.end')} icon="phoneend" kind="danger" onPress={hangUp} loading={ending} full={false} style={{ alignSelf: 'center', minWidth: 200 }} accessibilityLabel={t('call.endA11y')} />
    </View>
  );

  return (
    <Screen bg="night" scroll header={header} footer={footer} contentStyle={{ paddingHorizontal: 20, alignItems: 'center', flexGrow: 1 }}>
      <View style={{ width: 200, height: 200, alignItems: 'center', justifyContent: 'center', marginTop: 8 }}>
        <View style={{ position: 'absolute', width: 200, height: 200, borderRadius: 100, backgroundColor: night.glass, opacity: peerSpeaking && !ended ? 0.09 : 0.05 }} />
        <View style={{ position: 'absolute', width: 164, height: 164, borderRadius: 82, backgroundColor: night.glass, opacity: peerSpeaking && !ended ? 0.12 : 0.07 }} />
        <View style={{ opacity: ended || reconnecting ? 0.5 : 1 }}>
          <Avatar name={name} uri={avatarUri(peer)} size={128} ring={peerSpeaking && !ended && !reconnecting ? c.good : undefined} />
        </View>
      </View>

      <Text variant="display" align="center" style={{ color: night.ink, marginTop: 12 }}>
        {name}
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap', justifyContent: 'center' }}>
        <RatingText value={peer?.rating} size={13} color={night.ink2} />
        {peer?.state ? (
          <Text variant="label" weight="regular" style={{ color: night.ink2 }}>
            · {names.state(peer.state)}
          </Text>
        ) : null}
        {peerSpeaking && !ended && !reconnecting ? (
          <Text variant="label" weight="bold" style={{ color: night.ink }}>
            · {t('call.speaking')}
          </Text>
        ) : null}
      </View>
      <Text variant="title" weight="bold" align="center" style={{ color: night.ink, marginTop: 10 }} accessibilityRole="timer" accessibilityLabel={t('call.timerA11y', { time })}>
        {time}
      </Text>

      {ended ? (
        <GlassCard style={{ alignSelf: 'stretch', marginTop: 24, gap: 6, alignItems: 'center' }}>
          <Icon name={ended.by === 'moderation' ? 'shield' : 'phoneend'} size={26} color={night.ink} />
          <Text variant="heading" align="center" style={{ color: night.ink }} accessibilityRole="alert" accessibilityLiveRegion="assertive">
            {t(`ended.${ended.by}`, { name })}
          </Text>
          {ended.by === 'moderation' ? (
            <Text align="center" style={{ color: night.ink2 }}>
              {t('ended.moderationNote')}
            </Text>
          ) : null}
        </GlassCard>
      ) : (
        <>
          <View style={{ gap: 8, marginTop: 12, alignItems: 'center' }}>
            {status ? <GlassPill icon="warn" label={status} tone="warn" /> : null}
            {muted ? <GlassPill icon="micoff" label={t('call.youAreMuted')} /> : null}
            {game ? <GlassPill icon="game" label={t(`games.${game.game}.title`)} onPress={() => setGamesOpen(true)} /> : null}
            {peer ? call.peerIsFave ? <GlassPill icon="heart" filled label={t('call.inFaves')} /> : <GlassPill icon="heart" label={t('call.addFave')} onPress={online ? addFave : undefined} /> : null}
          </View>

          {call.topic ? (
            <GlassCard style={{ alignSelf: 'stretch', marginTop: 16, gap: 6 }}>
              <Text variant="caption" weight="bold" style={{ color: night.ink2, letterSpacing: 0.6, textTransform: 'uppercase' }}>
                {t('call.topic')}
              </Text>
              <Text size={14} numberOfLines={4} style={{ color: night.ink }}>
                {call.topic.text}
              </Text>
            </GlassCard>
          ) : null}

          {call.firstCallWithPeer ? (
            <View style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 12, paddingHorizontal: 4 }}>
              <Icon name="shield" size={16} color={night.ink2} />
              <Text variant="caption" size={12.5} style={{ flex: 1, color: night.ink2 }}>
                {t('call.firstCallTip')}
              </Text>
            </View>
          ) : null}
        </>
      )}
      {overlays}
    </Screen>
  );
}
