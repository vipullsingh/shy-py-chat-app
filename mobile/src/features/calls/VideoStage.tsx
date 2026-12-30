// C5 Video call. Spec: docs/screens/C5.md. Design: design/screens/dark/C5-video-call.svg
// Shown inside the call route while video is on: the other person full screen, own picture in a
// movable tile. Until a picture arrives the avatar placeholders from the mockup show.
//
// In Expo Go the call's WebView draws the pictures from a layer above this screen, so there the
// other person's picture gets a window between the top bar and the controls instead of the whole
// screen: everything that has to be seen and pressed stays outside it.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, PanResponder, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Call } from '@/api/calls';
import { useCall } from '@/state/call';
import { useMe } from '@/state/auth';
import { toast } from '@/state/ui';
import { useTheme } from '@/theme';
import { Avatar, Cover, IconButton, Text } from '@/ui';

import { end, setCamera, stopVideo, toggleMute } from './callManager';
import { GlassControl, GlassPill } from './parts';
import { useCallUI } from './store';
import { avatarUri, myAvatar } from './util';
import { VideoSurface } from './VideoSurface';
import { flipCamera, useHasVideo } from './videoTracks';

export function VideoStage({ call, time, onMinimise, onReport }: { call: Call; time: string; onMinimise: () => void; onReport: () => void }) {
  const { t } = useTranslation('calls');
  const { night } = useTheme();
  const insets = useSafeAreaInsets();
  const me = useMe();
  const session = useCall((s) => s.session);
  const muted = useCall((s) => !!s.current?.muted);
  const cameraOn = useCallUI((s) => s.cameraOn);
  const weak = useCallUI((s) => s.weak);
  const reconnecting = useCallUI((s) => s.reconnecting);
  const remote = useHasVideo(session, 'remote');
  const windowed = !!session?.placeVideo;
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const name = call.peer?.nickname ?? t('common:unavailableUser');

  // The own-video tile can be dragged anywhere.
  const [pos] = useState(() => new Animated.ValueXY());
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) + Math.abs(g.dy) > 4,
      onPanResponderGrant: () => pos.extractOffset(),
      onPanResponderMove: Animated.event([null, { dx: pos.x, dy: pos.y }], { useNativeDriver: false }),
      onPanResponderRelease: () => pos.flattenOffset(),
    }),
  );

  const flip = async () => {
    const next = facing === 'user' ? 'environment' : 'user';
    if (await flipCamera(session, next)) setFacing(next);
    else toast(t('video.flipUnavailable'));
  };

  const note = reconnecting ? t('call.reconnecting') : weak ? t('video.pausedWeak') : session && !remote ? t('video.peerCameraOff', { name }) : null;

  return (
    <View style={{ flex: 1 }}>
      {/* The other person, full screen (placeholder underneath the picture). */}
      <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ position: 'absolute', width: 460, height: 460, borderRadius: 230, backgroundColor: night.glass, opacity: 0.04 }} />
        <View style={{ position: 'absolute', width: 300, height: 300, borderRadius: 150, backgroundColor: night.glass, opacity: 0.05 }} />
        <Avatar name={name} uri={avatarUri(call.peer)} size={192} />
      </View>
      {windowed ? null : <VideoSurface session={session} who="remote" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />}

      <View style={{ paddingTop: insets.top + 8, paddingLeft: 4, paddingRight: 20, flexDirection: 'row', alignItems: 'center' }}>
        <IconButton icon="down" label={t('call.minimise')} onPress={onMinimise} color={night.ink} />
        <View style={{ flex: 1 }}>
          <Text weight="bold" size={17} numberOfLines={1} style={{ color: night.ink }}>
            {name}
          </Text>
          <Text variant="caption" style={{ color: night.ink2 }}>
            {time} · {t('video.label')}
          </Text>
        </View>
        <GlassPill icon="flag" label={t('common:report')} onPress={onReport} />
      </View>

      <Animated.View {...pan.panHandlers} accessible accessibilityLabel={t('video.selfTile')} style={{ position: 'absolute', top: insets.top + 68, right: 20, width: 108, height: 150, borderRadius: 20, overflow: 'hidden', borderWidth: 3, borderColor: night.bottom, transform: pos.getTranslateTransform() }}>
        <Cover seed={me?.nickname ?? '?'} height={144} />
        <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
          <Avatar name={me?.nickname ?? '?'} uri={myAvatar(me)} size={52} />
        </View>
        {cameraOn || windowed ? <VideoSurface session={session} who="local" mirror={facing === 'user'} radius={17} frame={3} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} /> : null}
        <View style={{ position: 'absolute', left: 6, bottom: 6, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' }}>
          <View style={{ position: 'absolute', inset: 0, backgroundColor: night.bottom, opacity: 0.7 }} />
          <Text variant="micro" weight="bold" style={{ color: night.ink }}>
            {cameraOn ? t('video.you') : t('video.youOff')}
          </Text>
        </View>
      </Animated.View>

      <View style={{ flex: 1, marginTop: windowed ? 12 : 0, marginBottom: windowed ? 14 : 0, marginHorizontal: windowed ? 12 : 0 }} pointerEvents="none">
        {windowed ? <VideoSurface session={session} who="remote" radius={24} style={{ flex: 1 }} /> : null}
      </View>

      <View style={{ paddingHorizontal: 12, paddingBottom: insets.bottom + 16, gap: 14 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 8 }}>
          {note ? <GlassPill icon="warn" label={note} tone="warn" style={{ alignSelf: 'flex-start' }} /> : null}
          <GlassPill icon="phone" label={t('video.toVoice')} onPress={() => void stopVideo()} style={{ alignSelf: 'flex-start' }} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
          <GlassControl icon="video" label={t('video.camera')} a11yLabel={cameraOn ? t('video.cameraOffA11y') : t('video.cameraOnA11y')} on={cameraOn} onPress={() => void setCamera(!cameraOn)} size={54} />
          <GlassControl icon="flip" label={t('video.flip')} onPress={flip} disabled={!cameraOn} size={54} />
          <GlassControl icon="sparkle" label={t('video.filters')} onPress={() => toast(t('video.filtersSoon'))} size={54} />
          <GlassControl icon={muted ? 'micoff' : 'mic'} label={muted ? t('call.unmute') : t('call.mute')} on={muted} onPress={toggleMute} size={54} />
          <GlassControl icon="phoneend" label={t('call.end')} danger onPress={() => void end('hangup')} size={54} />
        </View>
      </View>
    </View>
  );
}
