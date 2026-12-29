// Profile avatar with the Plus-only shapes (circle, squircle, hexagon, flower, heart, star).
// Lists and rows keep using the round <Avatar> from '@/ui'; this one is for profile heroes and the editor.
import { useId, type ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Path, Polygon, Rect, Image as SvgImage, Text as SvgText } from 'react-native-svg';

import type { UserBrief } from '@/api/models';
import { IllustrationAvatar } from '@/features/onboarding/Illustration';
import { avatarColors, border, fontFamily, useTheme } from '@/theme';

export const AVATAR_SHAPES = ['circle', 'squircle', 'hexagon', 'flower', 'heart', 'star'] as const;
export type AvatarShape = (typeof AVATAR_SHAPES)[number];

const star = () => {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 49 : 27;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    pts.push(`${(50 + r * Math.cos(a)).toFixed(1)},${(52 + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
};

// Clip shapes on a 100 x 100 box.
const SHAPE: Record<AvatarShape, () => ReactNode> = {
  circle: () => <Circle cx={50} cy={50} r={50} />,
  squircle: () => <Rect x={0} y={0} width={100} height={100} rx={30} />,
  hexagon: () => <Polygon points="50,2 92,26 92,74 50,98 8,74 8,26" />,
  flower: () => (
    <>
      <Circle cx={50} cy={24} r={24} />
      <Circle cx={76} cy={50} r={24} />
      <Circle cx={50} cy={76} r={24} />
      <Circle cx={24} cy={50} r={24} />
      <Circle cx={50} cy={50} r={28} />
    </>
  ),
  heart: () => <Path d="M50 94C14 68 2 46 8 28 14 10 38 6 50 24 62 6 86 10 92 28 98 46 86 68 50 94z" />,
  star: () => <Polygon points={star()} />,
};

export const isShape = (v: string | null | undefined): v is AvatarShape => !!v && (AVATAR_SHAPES as readonly string[]).includes(v);

export function ProfileAvatar({ name, avatar, uri, shape, size = 96, online }: { name: string; avatar?: UserBrief['avatar'] | null; /** Overrides avatar.url (a photo picked but not saved yet). */ uri?: string | null; shape?: string | null; size?: number; online?: boolean }) {
  const { c } = useTheme();
  const id = `clip${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const [bg, fg] = avatarColors(name || '?');
  const src = uri ?? avatar?.url ?? null;
  const sh: AvatarShape = isShape(shape) ? shape : 'circle';
  const dot = Math.max(12, size * 0.2);

  const body =
    !src && avatar?.kind === 'illustration' && avatar.key && sh === 'circle' ? (
      <IllustrationAvatar artKey={avatar.key} size={size} label={name} />
    ) : (
      <View accessible accessibilityRole="image" accessibilityLabel={name}>
        <Svg width={size} height={size} viewBox="0 0 100 100">
          <Defs>
            <ClipPath id={id}>{SHAPE[sh]()}</ClipPath>
          </Defs>
          <G clipPath={`url(#${id})`}>
            <Rect x={0} y={0} width={100} height={100} fill={bg} />
            {src ? (
              <SvgImage href={{ uri: src }} x={0} y={0} width={100} height={100} preserveAspectRatio="xMidYMid slice" />
            ) : (
              <SvgText x={50} y={66} fontSize={46} fontFamily={fontFamily.bold} fill={fg} textAnchor="middle">
                {(name || '?').trim().charAt(0).toUpperCase()}
              </SvgText>
            )}
          </G>
        </Svg>
      </View>
    );

  return (
    <View style={{ width: size, height: size }}>
      {body}
      {online ? <View style={{ position: 'absolute', right: size * 0.04, bottom: size * 0.04, width: dot, height: dot, borderRadius: dot / 2, backgroundColor: c.good, borderWidth: border.ring, borderColor: c.bg }} /> : null}
    </View>
  );
}
