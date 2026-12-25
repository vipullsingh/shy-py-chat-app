import { memo } from 'react';
import { SvgXml } from 'react-native-svg';

import { useTheme, type Colors } from '@/theme';

import { ICONS, type IconName } from './icons';

export type { IconName };

export type IconProps = {
  name: IconName;
  size?: number;
  /** A theme colour key or any colour string. Defaults to `ink`. */
  color?: keyof Omit<Colors, 'scrimOpacity'> | (string & {});
  /** Fill the shape (stars, hearts). */
  filled?: boolean;
  strokeWidth?: number;
};

/** The ShyPy icon set (design/src/icons.mjs). Decorative by default: label the pressable around it. */
export const Icon = memo(function Icon({ name, size = 24, color = 'ink', filled, strokeWidth = 2 }: IconProps) {
  const { c } = useTheme();
  const themed = (c as Record<string, string | number>)[color];
  const col = typeof themed === 'string' ? themed : color;
  const body = ICONS[name].replace(/currentColor/g, col);
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${filled ? col : 'none'}" stroke="${col}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  return <SvgXml xml={xml} width={size} height={size} />;
});
