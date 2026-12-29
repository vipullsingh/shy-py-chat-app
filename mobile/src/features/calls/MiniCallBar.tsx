// Mini call bar above the tab bar during a call (PRD section 2 "Active call"). Reads useCall().current;
// tapping returns to /call/[id]. Mounted once in src/app/_layout.tsx, so it also hosts the realtime wiring.
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { useCall } from '@/state/call';
import { border, useTheme } from '@/theme';
import { Avatar, Icon, IconButton, Text } from '@/ui';

import { toggleMute } from './callManager';
import { useCallUI } from './store';
import { useCallRealtime } from './useCallRealtime';
import { BAR_STEP, clock, useNow, useOverlayPlace } from './util';

export function MiniCallBar() {
  useCallRealtime();
  const { t } = useTranslation('calls');
  const { c } = useTheme();
  const place = useOverlayPlace();
  const current = useCall((s) => s.current);
  const reconnecting = useCallUI((s) => s.reconnecting);
  const held = useCallUI((s) => s.held);
  const speaking = useCallUI((s) => s.peerSpeaking);
  const now = useNow(1000, !!current);

  if (!current || !place.visible) return null;
  const time = clock((now - current.startedAt) / 1000);
  const open = () => {
    useCall.getState().update({ minimised: false });
    router.push(`/call/${current.callId}`);
  };

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 12, right: 12, bottom: place.bottom, zIndex: 20 }}>
      <View style={{ minHeight: BAR_STEP - 8, borderRadius: 20, backgroundColor: c.goodSoft, borderWidth: border.thin, borderColor: c.good, flexDirection: 'row', alignItems: 'center', paddingLeft: 10, paddingRight: 4 }}>
        <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={t('mini.returnA11y', { name: current.peer.nickname, time })} style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, opacity: pressed ? 0.7 : 1 })}>
          <Avatar name={current.peer.nickname} uri={current.peer.avatarUrl} size={36} ring={speaking && !reconnecting} />
          <View style={{ flex: 1 }}>
            <Text variant="label" size={14} weight="bold" numberOfLines={1}>
              {current.peer.nickname}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Icon name="phone" size={13} color="goodInk" />
              <Text variant="caption" weight="semibold" color="goodInk" numberOfLines={1} style={{ flexShrink: 1 }}>
                {reconnecting ? t('call.reconnecting') : held ? t('call.onHoldShort') : `${time} · ${t('mini.tapToReturn')}`}
              </Text>
            </View>
          </View>
        </Pressable>
        <IconButton icon={current.muted ? 'micoff' : 'mic'} label={current.muted ? t('call.unmute') : t('call.mute')} onPress={toggleMute} color={current.muted ? c.dangerInk : c.ink} />
      </View>
    </View>
  );
}
