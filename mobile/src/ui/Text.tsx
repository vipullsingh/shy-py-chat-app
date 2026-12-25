import { Text as RNText, type TextProps as RNTextProps, type TextStyle } from 'react-native';

import { fontSize, useTheme, type Colors } from '@/theme';

export type TextVariant = 'display' | 'title' | 'heading' | 'body' | 'label' | 'caption' | 'micro';
export type TextWeight = 'regular' | 'medium' | 'semibold' | 'bold' | 'black';
/** A theme colour key, or any colour string (for white text on night / brand backgrounds). */
export type TextColor = keyof Omit<Colors, 'scrimOpacity'> | (string & {});

const WEIGHT: Record<TextWeight, TextStyle['fontWeight']> = { regular: '400', medium: '500', semibold: '600', bold: '700', black: '800' };
const DEFAULT_WEIGHT: Record<TextVariant, TextWeight> = { display: 'black', title: 'black', heading: 'bold', body: 'regular', label: 'semibold', caption: 'regular', micro: 'medium' };
const LINE: Record<TextVariant, number> = { display: 34, title: 28, heading: 24, body: 22, label: 18, caption: 17, micro: 15 };

export type TextProps = RNTextProps & {
  variant?: TextVariant;
  weight?: TextWeight;
  color?: TextColor;
  align?: TextStyle['textAlign'];
  /** Override the variant's font size. */
  size?: number;
};

/** All text goes through this component so dynamic type (up to 200%) and theme colours apply everywhere. */
export function Text({ variant = 'body', weight, color = 'ink', align, size, style, ...rest }: TextProps) {
  const { c } = useTheme();
  const resolved = (c as Record<string, string | number>)[color];
  const fs = size ?? fontSize[variant];
  return (
    <RNText
      maxFontSizeMultiplier={2}
      {...rest}
      style={[
        { fontSize: fs, lineHeight: size ? Math.round(size * 1.45) : LINE[variant], fontWeight: WEIGHT[weight ?? DEFAULT_WEIGHT[variant]], color: typeof resolved === 'string' ? resolved : color, textAlign: align },
        style,
      ]}
    />
  );
}
