// Mini room bar: shown above the tab bar while a live room keeps playing after its screen was closed
// (K4). Tapping returns to the room; the room is left with the Leave button, when a call starts, when
// the room ends, or on sign-out. Mounted once in src/app/_layout.tsx.
import { router } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import type { Room } from '@/api/models';
import type { RoomClosedEvent } from '@/api/rooms';
import { mmss } from '@/features/chats/format';
import { showError } from '@/features/chats/errors';
import { BAR_STEP, useOverlayPlace } from '@/features/calls/util';
import { useSocketEvent } from '@/realtime/socket';
import { queryClient, toast, useCall } from '@/state';
import { useTheme } from '@/theme';
import { Icon, IconButton, Text } from '@/ui';

import { clubKeys } from './data';
import { leaveHeldRoom, noteHeldRoom, releaseHeldRoom, toggleHeldMute, useHeldRoom } from './heldRoom';
import { useClosing } from './RoomClosing';

export function MiniRoomBar() {
  const { t } = useTranslation('clubs');
  const { c } = useTheme();
  const place = useOverlayPlace();
  const held = useHeldRoom((s) => s.held);
  const inCall = useCall((s) => !!s.current);

  // A call takes the microphone: leave the room when one starts.
  useEffect(() => {
    if (inCall && held) void leaveHeldRoom();
  }, [inCall, held]);
  // Signing out unmounts the bar: do not keep listening.
  useEffect(() => () => void leaveHeldRoom(), []);

  const closed = (e: RoomClosedEvent, text: string) => {
    if (!held || e?.roomId !== held.roomId) return;
    void releaseHeldRoom();
    void queryClient.invalidateQueries({ queryKey: clubKeys.all });
    toast(text);
  };
  useSocketEvent<RoomClosedEvent>('room.ended', (e) => closed(e, e?.reason === 'inactive' ? t('room.miniEndedInactive') : e?.reason === 'max_duration' ? t('room.miniEndedMax') : t('room.miniEnded')));
  // "disconnected": the server took us out because this phone had lost the room's audio.
  useSocketEvent<RoomClosedEvent>('room.removed', (e) => closed(e, e?.reason === 'disconnected' ? t('room.miniDropped') : t('room.miniRemoved')));
  // The room is about to close by itself: say so in the bar.
  useSocketEvent<Room>('room.updated', (r) => r && noteHeldRoom(r));
  const closing = useClosing(held?.closesAt, held?.closeReason);

  if (!held || !place.visible) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 12, right: 12, bottom: place.bottom, zIndex: 20 }}>
      <View style={{ minHeight: BAR_STEP - 8, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.danger, flexDirection: 'row', alignItems: 'center', paddingLeft: 12, paddingRight: 4 }}>
        <Pressable
          onPress={() => router.push(`/room/${held.roomId}`)}
          accessibilityRole="button"
          accessibilityLabel={t('room.miniReturnA11y', { title: held.title })}
          style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, opacity: pressed ? 0.7 : 1 })}>
          <Icon name="speaker" size={22} color={c.dangerInk} />
          <View style={{ flex: 1 }}>
            <Text variant="label" size={14} weight="bold" numberOfLines={1}>
              {held.title}
            </Text>
            <Text variant="caption" weight="semibold" color={closing ? 'dangerInk' : 'ink2'} numberOfLines={1}>
              {closing ? t('room.miniClosing', { time: mmss(closing.seconds) }) : t('room.miniSub', { club: held.clubName })}
            </Text>
          </View>
        </Pressable>
        {held.canSpeak ? (
          <IconButton icon={held.muted ? 'micoff' : 'mic'} label={held.muted ? t('room.unmute') : t('room.mute')} onPress={() => void toggleHeldMute().catch((e) => showError(e, { plus: false }))} color={held.muted ? c.dangerInk : c.ink} />
        ) : null}
        <IconButton icon="logout" label={t('room.leave')} onPress={() => void leaveHeldRoom().then(() => queryClient.invalidateQueries({ queryKey: clubKeys.all }))} color={c.dangerInk} />
      </View>
    </View>
  );
}
