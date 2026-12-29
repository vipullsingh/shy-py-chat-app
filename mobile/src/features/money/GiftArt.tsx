// How a gift looks everywhere: its icon on a disc tinted with the gift's own colour (both come from the server catalogue).
import { useQuery } from '@tanstack/react-query';
import { View } from 'react-native';

import type { Gift } from '@/api/models';
import { moneyApi } from '@/api/money';
import { qk } from '@/features/profile/shared';
import { border, useTheme } from '@/theme';
import { Icon, type IconName } from '@/ui';
import { ICONS } from '@/ui/icons';

const isHex = (v: string | undefined | null): v is string => !!v && /^#[0-9a-f]{6}$/i.test(v);

export function GiftArt({ gift, size = 52 }: { gift: Pick<Gift, 'art' | 'color'> | null | undefined; size?: number }) {
  const { c } = useTheme();
  const tint = isHex(gift?.color) ? gift.color : null;
  const art = (gift && gift.art in ICONS ? gift.art : 'gift') as IconName;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: tint ? `${tint}33` : c.primarySoft, borderWidth: border.thin, borderColor: tint ?? c.primaryText }}>
      <Icon name={art} size={size * 0.5} color={tint ?? c.primaryText} />
    </View>
  );
}

/** The gift catalogue without a receiver (names, art and prices for profiles and the wish list). */
export function useGiftCatalogue(enabled = true) {
  return useQuery({ queryKey: qk.gifts(), queryFn: () => moneyApi.gifts(), staleTime: 30 * 60_000, enabled, select: (d) => d.gifts });
}
