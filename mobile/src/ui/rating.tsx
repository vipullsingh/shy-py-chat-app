import { Pressable, View, type ViewStyle } from 'react-native';

import { coinColors, useTheme } from '@/theme';

import { Icon } from './Icon';
import { Text } from './Text';

/** Five stars. Read-only unless `onChange` is given (C7 Rate call). */
export function Stars({ value, onChange, size = 36, gap = 10, style }: { value: number; onChange?: (stars: number) => void; size?: number; gap?: number; style?: ViewStyle }) {
  const { c } = useTheme();
  return (
    <View style={[{ flexDirection: 'row', gap }, style]} accessible={!onChange} accessibilityLabel={onChange ? undefined : `${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => {
        const star = <Icon name="star" size={size} color={n <= value ? coinColors.fill : c.ink3} filled={n <= value} strokeWidth={1.6} />;
        return onChange ? (
          <Pressable key={n} onPress={() => onChange(n)} hitSlop={Math.max(0, (44 - size) / 2)} accessibilityRole="button" accessibilityLabel={`${n} ${n === 1 ? 'star' : 'stars'}`} accessibilityState={{ selected: n <= value }}>
            {star}
          </Pressable>
        ) : (
          <View key={n}>{star}</View>
        );
      })}
    </View>
  );
}

/** "★ 4.8" or "★ New" (a profile shows a rating only after 5 ratings). */
export function RatingText({ value, size = 12, color }: { value?: number | null; size?: number; color?: string }) {
  const { c } = useTheme();
  const label = value == null ? 'New' : value.toFixed(1);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }} accessible accessibilityLabel={value == null ? 'New, no rating yet' : `Rated ${label} out of 5`}>
      <Icon name="star" size={size} color={coinColors.fill} filled strokeWidth={1} />
      <Text weight="semibold" style={{ fontSize: size, lineHeight: size * 1.4, color: color ?? c.ink2 }}>{label}</Text>
    </View>
  );
}
