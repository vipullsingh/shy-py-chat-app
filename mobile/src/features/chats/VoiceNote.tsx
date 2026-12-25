// Voice message player. The audio player is created only after the first tap, so a long chat
// does not hold one native player per message.
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { useTheme } from '@/theme';
import { Icon, Text } from '@/ui';

import { mmss } from './format';

const BARS = [8, 14, 20, 12, 18, 24, 10, 16, 22, 14, 8, 18, 12, 6, 10];

type Props = { url: string | null; durationSec: number | null; own?: boolean };

function Body({ own, playing, progress, seconds, onPress, disabled }: { own?: boolean; playing: boolean; progress: number; seconds: number; onPress: () => void; disabled?: boolean }) {
  const { c } = useTheme();
  const { t } = useTranslation('chats');
  const fg = own ? c.primaryInk : c.ink2;
  const on = own ? c.primaryInk : c.primary;
  const done = Math.round(progress * BARS.length);
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={t(playing ? 'voice.pause' : 'voice.play', { time: mmss(seconds) })}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, opacity: disabled ? 0.5 : 1 }}>
      <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: own ? c.primaryInk : c.primary, alignItems: 'center', justifyContent: 'center' }}>
        {playing ? (
          <View style={{ flexDirection: 'row', gap: 3 }}>
            <View style={{ width: 3, height: 11, borderRadius: 1.5, backgroundColor: own ? c.primary : c.primaryInk }} />
            <View style={{ width: 3, height: 11, borderRadius: 1.5, backgroundColor: own ? c.primary : c.primaryInk }} />
          </View>
        ) : (
          <Icon name="play" size={14} color={own ? c.primary : c.primaryInk} filled />
        )}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        {BARS.map((h, i) => (
          <View key={i} style={{ width: 3, height: h, borderRadius: 1.5, backgroundColor: i < done ? on : fg, opacity: i < done ? 1 : 0.45 }} />
        ))}
      </View>
      <Text variant="micro" weight="semibold" style={{ color: fg, minWidth: 30 }}>
        {mmss(seconds)}
      </Text>
    </Pressable>
  );
}

function Playing({ url, durationSec, own }: { url: string; durationSec: number | null; own?: boolean }) {
  const player = useAudioPlayer(url);
  const status = useAudioPlayerStatus(player);
  useEffect(() => {
    try {
      player.play();
    } catch {
      // The source could not start: the button stays in its idle state.
    }
  }, [player]);
  useEffect(() => {
    if (!status.didJustFinish) return;
    try {
      player.pause();
      void player.seekTo(0);
    } catch {
      // Already released.
    }
  }, [status.didJustFinish, player]);
  const total = status.duration > 0 ? status.duration : (durationSec ?? 0);
  const progress = total > 0 ? Math.min(1, status.currentTime / total) : 0;
  return (
    <Body
      own={own}
      playing={status.playing}
      progress={progress}
      seconds={status.playing || status.currentTime > 0 ? Math.max(0, total - status.currentTime) : total}
      onPress={() => {
        try {
          if (status.playing) player.pause();
          else player.play();
        } catch {
          // Already released.
        }
      }}
    />
  );
}

export function VoiceNote({ url, durationSec, own }: Props) {
  const [active, setActive] = useState(false);
  if (active && url) return <Playing url={url} durationSec={durationSec} own={own} />;
  return <Body own={own} playing={false} progress={0} seconds={durationSec ?? 0} disabled={!url} onPress={() => setActive(true)} />;
}
