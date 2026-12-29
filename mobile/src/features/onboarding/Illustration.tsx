// The ShyPy avatar illustrations. GET /meta lists the keys; the art is bundled here so an avatar
// never needs a network request. Unknown keys fall back to the first letter.
import { View, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { avatarColors, border, useTheme } from '@/theme';
import { Avatar } from '@/ui';

/** 24 x 24 line art, drawn with 2 px round strokes like the icon set. */
const ART: Record<string, string> = {
  mango: 'M12 5c4 0 7 4 6.5 8.5S14 21 11 20s-6-4-5.5-8S8 5 12 5z M12 5c0-1.4.9-2.6 2.4-3',
  kite: 'M12 2l7 8-7 9-7-9z M12 2v17 M5 10h14 M12 19c0 2 2 1.2 2 3',
  chai: 'M6 9h10v6a4 4 0 0 1-4 4h-2a4 4 0 0 1-4-4z M16 11h1.5a2 2 0 0 1 0 4H16 M9 3c-1 1.2 1 1.8 0 3 M13 3c-1 1.2 1 1.8 0 3',
  peacock: 'M12 22V11 M12 11c-4 0-6-3-6-5.5S8.5 2 12 2s6 1 6 3.5S16 11 12 11z M12 4.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  lotus: 'M12 20c-3 0-8-2-9-7 3 0 5 1 6 3 M12 20c3 0 8-2 9-7-3 0-5 1-6 3 M12 20c-3-3-3-9 0-13 3 4 3 10 0 13z',
  auto: 'M4 16v-5a6 6 0 0 1 6-6h4l5 6v5 M11 5v6h8 M10 17h6 M8 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4z M18 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  moon: 'M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z',
  parrot: 'M8 21c0-4 1-6 3-8a5 5 0 1 1 6-6c1.5 0 3 1 3 3h-3c0 6-3 11-9 11z M14.5 7.5h.01',
  tiger: 'M5 5l2 4a6.5 6.5 0 1 0 10 0l2-4-4 1.5a7 7 0 0 0-6 0z M9.5 13h.01 M14.5 13h.01 M11 16.5l1 1 1-1 M12 8v2.5',
  sitar: 'M17 3l4 4 M19 5l-7.5 7.5 M8 11a5 5 0 1 0 0 10 5 5 0 0 0 0-10z M6.5 14.5l3 3',
  cloud: 'M7 18a4 4 0 0 1-.5-8 6 6 0 0 1 11.5 1.5A3.5 3.5 0 0 1 17.5 18z',
  rocket: 'M12 2c4 3 5 8 3 13H9C7 10 8 5 12 2z M9 13l-3 3 1 3 3-2 M15 13l3 3-1 3-3-2 M12 19v3 M12 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z',
};

/** Keys used when /meta cannot be reached. */
export const ILLUSTRATION_KEYS = Object.keys(ART);

export function IllustrationAvatar({ artKey, size = 48, ring, online, label, style }: { artKey: string; size?: number; ring?: boolean | string; online?: boolean; label?: string; style?: ViewStyle }) {
  const { c } = useTheme();
  const art = ART[artKey];
  if (!art) return <Avatar name={label ?? artKey} size={size} ring={ring} online={online} style={style} />;
  const [bg, fg] = avatarColors(artKey);
  const pad = ring ? 4 : 0;
  const dot = Math.max(10, size * 0.28);
  return (
    <View style={[{ width: size + pad * 2, height: size + pad * 2, alignItems: 'center', justifyContent: 'center' }, style]} accessible accessibilityRole="image" accessibilityLabel={label ?? artKey}>
      {ring ? <View style={{ position: 'absolute', inset: 0, borderRadius: size, borderWidth: border.ring, borderColor: typeof ring === 'string' ? ring : c.good }} /> : null}
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
        <Svg width={size * 0.58} height={size * 0.58} viewBox="0 0 24 24">
          <Path d={art} stroke={fg} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </Svg>
      </View>
      {online ? <View style={{ position: 'absolute', right: pad, bottom: pad, width: dot, height: dot, borderRadius: dot / 2, backgroundColor: c.good, borderWidth: border.control, borderColor: c.surface }} /> : null}
    </View>
  );
}
