import { View, type ViewStyle } from 'react-native';
import Svg, { Circle, Ellipse, G, Path, Text as SvgText } from 'react-native-svg';

import { coinColors, fontFamily, logoColors, useTheme } from '@/theme';

import { Text } from './Text';

/** The ShyPy mark: a speech bubble with two shy eyes and a blush. `size` is the rendered width. */
export function Logo({ size = 64, fill, eye = '#FFFFFF' }: { size?: number; fill?: string; eye?: string }) {
  const { c } = useTheme();
  return (
    <Svg width={size} height={size * 0.92} viewBox="-36 -36 72 66" accessibilityLabel="ShyPy">
      <G>
        <Path d="M-34 -8a26 26 0 0 1 26-26h16a26 26 0 0 1 26 26v6a26 26 0 0 1-26 26h-10l-16 13 3-15a26 26 0 0 1-19-24z" fill={fill ?? c.primary} />
        <Ellipse cx={-10} cy={-7} rx={4.5} ry={6.5} fill={eye} />
        <Ellipse cx={12} cy={-7} rx={4.5} ry={6.5} fill={eye} />
        <Ellipse cx={-20} cy={6} rx={5.5} ry={3} fill={logoColors.blush} opacity={0.9} />
        <Ellipse cx={22} cy={6} rx={5.5} ry={3} fill={logoColors.blush} opacity={0.9} />
      </G>
    </Svg>
  );
}

/** A ShyPy coin. Same look in both themes. */
export function Coin({ size = 18 }: { size?: number }) {
  const r = size / 2;
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <Circle cx={r} cy={r} r={r} fill={coinColors.fill} />
      <Circle cx={r} cy={r} r={r * 0.7} stroke={coinColors.ring} strokeWidth={Math.max(1, r * 0.12)} fill="none" />
      <SvgText x={r} y={r + r * 0.34} fontSize={r * 0.95} fontFamily={fontFamily.black} fill={coinColors.ink} textAnchor="middle">
        S
      </SvgText>
    </Svg>
  );
}

/** Coin balance or price pill, e.g. in the feed top bar. */
export function CoinPill({ amount, style }: { amount: number | string; style?: ViewStyle }) {
  const { c } = useTheme();
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 30, paddingVertical: 2, paddingLeft: 6, paddingRight: 10, borderRadius: 15, backgroundColor: c.accentSoft }, style]} accessible accessibilityLabel={`${amount} coins`}>
      <Coin size={18} />
      <Text variant="label" weight="bold" color="accentInk" numberOfLines={1}>
        {typeof amount === 'number' ? amount.toLocaleString('en-IN') : amount}
      </Text>
    </View>
  );
}
