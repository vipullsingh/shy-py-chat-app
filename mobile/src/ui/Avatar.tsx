import { Image } from 'expo-image';
import { View, type ViewStyle } from 'react-native';

import { avatarColors, border, control, useTheme } from '@/theme';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export type AvatarProps = {
  /** Nickname. Decides the fallback colour and initial. */
  name: string;
  /** Photo or illustration URL. Falls back to the coloured initial. */
  uri?: string | null;
  /** Diameter in points. */
  size?: number;
  online?: boolean;
  /** true = green "speaking / available" ring, or pass a colour. */
  ring?: boolean | string;
  /** Hide who it is (Visitors for free users, photos from strangers). */
  blur?: boolean;
  style?: ViewStyle;
};

export function Avatar({ name, uri, size = control.avatar, online, ring, blur, style }: AvatarProps) {
  const { c } = useTheme();
  const [bg, fg] = avatarColors(name || '?');
  const ringColor = ring === true ? c.good : ring || undefined;
  const pad = ringColor ? 3 : 0;
  const dot = Math.max(9, size * 0.26);
  return (
    <View style={[{ width: size + pad * 2, height: size + pad * 2, alignItems: 'center', justifyContent: 'center' }, style]} accessible accessibilityRole="image" accessibilityLabel={blur ? 'Hidden profile' : `${name}${online ? ', online' : ''}`}>
      {ringColor ? <View style={{ position: 'absolute', inset: 0, borderRadius: size, borderWidth: border.ring, borderColor: ringColor }} /> : null}
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', opacity: blur ? 0.55 : 1 }}>
        {uri ? (
          <Image source={{ uri }} style={{ width: size, height: size }} contentFit="cover" blurRadius={blur ? 24 : 0} transition={150} />
        ) : blur ? null : (
          <Text weight="bold" allowFontScaling={false} style={{ fontSize: size * 0.46, lineHeight: size * 0.6, color: fg }}>
            {(name || '?').trim().charAt(0).toUpperCase()}
          </Text>
        )}
      </View>
      {online ? <View style={{ position: 'absolute', right: pad, bottom: pad, width: dot, height: dot, borderRadius: dot / 2, backgroundColor: c.good, borderWidth: border.control, borderColor: c.surface }} /> : null}
    </View>
  );
}

export type CoverProps = {
  /** Any stable string (club name, user name). Decides the placeholder colour. */
  seed: string;
  uri?: string | null;
  width?: ViewStyle['width'];
  height: number;
  radius?: number;
  icon?: IconName;
  blur?: boolean;
  style?: ViewStyle;
};

/** Photo or cover image with a pastel placeholder. */
export function Cover({ seed, uri, width = '100%', height, radius = 0, icon, blur, style }: CoverProps) {
  const [bg, fg] = avatarColors(seed || '?');
  return (
    <View style={[{ width, height, borderRadius: radius, backgroundColor: bg, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, style]}>
      {uri ? <Image source={{ uri }} style={{ position: 'absolute', inset: 0 }} contentFit="cover" blurRadius={blur ? 30 : 0} transition={150} /> : null}
      {!uri ? (
        <>
          <View style={{ position: 'absolute', right: '12%', top: '14%', width: height * 0.4, height: height * 0.4, borderRadius: height, backgroundColor: fg, opacity: 0.12 }} />
          <View style={{ position: 'absolute', left: '10%', bottom: '12%', width: height * 0.28, height: height * 0.28, borderRadius: height, backgroundColor: fg, opacity: 0.1 }} />
          {icon ? <Icon name={icon} size={Math.min(48, height * 0.36)} color={fg} /> : null}
        </>
      ) : null}
    </View>
  );
}
