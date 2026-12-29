// Plays a short gift animation when a `call.gift` or `room.gift` event arrives (S3 "After sending").
// It is mounted with the global gift sheet, and a call or room screen may also mount it: only one
// instance plays at a time. Purely decorative: it never takes touches.
import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';

import type { Gift } from '@/api/models';
import { moneyApi, type GiftEvent, type GiftPicker } from '@/api/money';
import { qk } from '@/features/profile/shared';
import { useSocketEvent } from '@/realtime/socket';
import { useAuth } from '@/state/auth';
import { queryClient } from '@/state/query';
import { border, motion, useTheme } from '@/theme';
import { Text } from '@/ui';

import { GiftArt } from './GiftArt';

let owner: object | null = null;

async function findGift(giftId: string): Promise<Gift | null> {
  for (const [, data] of queryClient.getQueriesData<GiftPicker>({ queryKey: ['gifts'] })) {
    const hit = data?.gifts?.find((g) => g.id === giftId);
    if (hit) return hit;
  }
  try {
    const data = await queryClient.fetchQuery({ queryKey: qk.gifts(), queryFn: () => moneyApi.gifts(), staleTime: 30 * 60_000 });
    return data.gifts.find((g) => g.id === giftId) ?? null;
  } catch {
    return null;
  }
}

/** The floating gift itself: springs in, holds, then floats up and fades. Also used by the gift sheet. */
export function GiftFly({ gift, size = 112 }: { gift: Pick<Gift, 'art' | 'color'> | null; size?: number }) {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.set(withSequence(withSpring(1, { damping: 9, stiffness: 140 }), withDelay(900, withTiming(2, { duration: motion.slow }))));
  }, [progress]);
  const style = useAnimatedStyle(() => {
    const p = progress.get();
    const shown = Math.min(p, 1);
    const leaving = Math.max(0, p - 1);
    return { opacity: Math.min(1, shown * 1.5) * (1 - leaving), transform: [{ translateY: -90 * leaving }, { scale: 0.3 + 0.7 * shown + 0.15 * leaving }] };
  });
  return (
    <Animated.View style={style}>
      <GiftArt gift={gift} size={size} />
    </Animated.View>
  );
}

type Burst = { id: number; gift: Gift | null; from: string; note: string };

export function GiftBurst() {
  const { t } = useTranslation('money');
  const { c } = useTheme();
  const [me] = useState(() => ({}));
  const [burst, setBurst] = useState<Burst | null>(null);

  // Several instances may be mounted (root layout, a call screen): the first one plays, the others stay silent.
  useEffect(() => {
    if (!owner) owner = me;
    return () => {
      if (owner === me) owner = null;
    };
  }, [me]);

  const onGift = (e: GiftEvent) => {
    if (owner !== me || !e?.giftId) return;
    // The sender already saw the "sent" animation in the gift sheet.
    if (e.from?.id && e.from.id === useAuth.getState().bootstrap?.me?.id) return;
    void findGift(e.giftId).then((gift) => {
      setBurst({ id: Date.now(), gift, from: e.from?.nickname ?? '', note: e.note ?? '' });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    });
  };
  useSocketEvent<GiftEvent>('call.gift', onGift);
  useSocketEvent<GiftEvent>('room.gift', onGift);

  useEffect(() => {
    if (!burst) return;
    const timer = setTimeout(() => setBurst(null), 2600);
    return () => clearTimeout(timer);
  }, [burst]);

  if (!burst) return null;
  const label = burst.gift ? t('gift.received', { name: burst.from, gift: burst.gift.name }) : t('gift.receivedPlain', { name: burst.from });
  return (
    <View pointerEvents="none" accessible accessibilityLiveRegion="polite" accessibilityLabel={label} style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', gap: 14, zIndex: 40 }}>
      <GiftFly key={burst.id} gift={burst.gift} size={128} />
      <View style={{ maxWidth: '80%', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 18, backgroundColor: c.surface, borderWidth: border.hairline, borderColor: c.line, gap: 2 }}>
        <Text weight="bold" align="center">
          {label}
        </Text>
        {burst.note ? (
          <Text variant="caption" color="ink2" align="center">
            {burst.note}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
