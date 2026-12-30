// Pieces of the live room screen (K4).
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import type { RoomPerson } from '@/api/models';
import { avatarUri } from '@/features/chats/format';
import { useTheme } from '@/theme';
import type { VoiceSession } from '@/voice';
import { Avatar, Icon, Text, type IconName } from '@/ui';

/** A speaker in the grid: avatar with a speaking ring, moderator crown and muted mark. */
export function SpeakerTile({ person, speaking, me, onPress }: { person: RoomPerson; speaking: boolean; me: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const { t } = useTranslation('clubs');
  const name = person.user.nickname;
  const label = [me ? t('room.youA11y', { name }) : name, person.moderator ? t('room.moderator') : t('room.speaker'), person.muted ? t('room.mutedA11y') : speaking ? t('room.speakingA11y') : ''].filter(Boolean).join(', ');
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={{ width: '25%', alignItems: 'center', paddingVertical: 6, gap: 4 }}>
      <View style={{ width: 72, height: 72, alignItems: 'center', justifyContent: 'center' }}>
        {speaking && !person.muted ? <View style={{ position: 'absolute', inset: -3, borderRadius: 40, borderWidth: 2, borderColor: c.good, opacity: 0.35 }} /> : null}
        <Avatar name={name} uri={avatarUri(person.user)} size={60} ring={speaking && !person.muted} />
        {person.moderator ? (
          <View style={{ position: 'absolute', top: 0, right: 0, width: 22, height: 22, borderRadius: 11, backgroundColor: c.accent, borderWidth: 2, borderColor: c.bg, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="crown" size={12} color={c.shadow} />
          </View>
        ) : null}
        {person.muted ? (
          <View style={{ position: 'absolute', bottom: 0, right: 0, width: 22, height: 22, borderRadius: 11, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="micoff" size={13} color={c.danger} />
          </View>
        ) : null}
      </View>
      <Text size={12.5} weight="semibold" numberOfLines={1} style={{ maxWidth: '92%' }}>
        {me ? t('room.you') : name}
      </Text>
      {person.moderator ? (
        <Text variant="micro" color="ink2" numberOfLines={1}>
          {t('room.moderator')}
        </Text>
      ) : null}
    </Pressable>
  );
}

export function OpenSeat({ onPress, disabled }: { onPress?: () => void; disabled?: boolean }) {
  const { c } = useTheme();
  const { t } = useTranslation('clubs');
  return (
    <Pressable onPress={disabled ? undefined : onPress} accessibilityRole="button" accessibilityLabel={t('room.openSeatA11y')} accessibilityState={{ disabled: !!disabled }} style={{ width: '25%', alignItems: 'center', paddingVertical: 6, gap: 4 }}>
      <View style={{ width: 72, height: 72, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 60, height: 60, borderRadius: 30, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.ink3, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="plus" size={22} color={c.ink2} />
        </View>
      </View>
      <Text size={12.5} color="ink2" numberOfLines={1}>
        {t('room.openSeat')}
      </Text>
    </Pressable>
  );
}

export function ListenerDot({ person, me, onPress }: { person: RoomPerson; me: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const { t } = useTranslation('clubs');
  const name = person.user.nickname;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={[me ? t('room.youA11y', { name }) : name, t('room.listener'), person.handRaised ? t('room.handRaisedA11y') : '', person.invited ? t('room.invitedA11y') : ''].filter(Boolean).join(', ')} style={{ width: 44, height: 48, alignItems: 'center', justifyContent: 'center' }}>
      <Avatar name={name} uri={avatarUri(person.user)} size={36} ring={me ? c.primary : undefined} />
      {person.handRaised ? (
        <View style={{ position: 'absolute', top: 0, right: 0, width: 18, height: 18, borderRadius: 9, backgroundColor: c.primary, borderWidth: 1.5, borderColor: c.bg, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="hand" size={11} color={c.primaryInk} />
        </View>
      ) : null}
    </Pressable>
  );
}

export type BarState = 'on' | 'active' | 'danger' | 'idle';

/** One button of the bottom bar: a round icon with its label under it. */
export function BarButton({ icon, label, state = 'idle', disabled, onPress, a11y }: { icon: IconName; label: string; state?: BarState; disabled?: boolean; onPress: () => void; a11y?: string }) {
  const { c } = useTheme();
  const fill = state === 'on' ? c.primary : state === 'active' ? c.primarySoft : state === 'danger' ? c.dangerSoft : c.surface2;
  const color = state === 'on' ? c.primaryInk : state === 'active' ? c.primaryText : state === 'danger' ? c.dangerInk : c.ink;
  return (
    <Pressable onPress={disabled ? undefined : onPress} accessibilityRole="button" accessibilityLabel={a11y ?? label} accessibilityState={{ disabled: !!disabled, selected: state === 'on' || state === 'active' }} style={({ pressed }) => ({ flex: 1, alignItems: 'center', gap: 6, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 })}>
      <View style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: fill, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={24} color={color} />
      </View>
      <Text variant="micro" weight="medium" align="center" numberOfLines={2} maxFontSizeMultiplier={1.4} style={{ color: state === 'danger' ? c.dangerInk : c.ink2 }}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Room volume, 0 to 1. A session with its own volume call is asked directly (WebView audio).
 * Otherwise this reaches into the LiveKit room the session exposes and sets the playback volume
 * of every remote participant. Returns false when the session cannot do it.
 */
export function setRoomVolume(session: VoiceSession | null, volume: number): boolean {
  if (session?.setVolume) {
    void session.setVolume(volume).catch(() => {});
    return true;
  }
  const room = session?.room as { remoteParticipants?: Map<string, { setVolume?: (v: number) => void }> } | null | undefined;
  if (!room?.remoteParticipants) return false;
  try {
    room.remoteParticipants.forEach((p) => p.setVolume?.(volume));
    return true;
  } catch {
    return false;
  }
}
