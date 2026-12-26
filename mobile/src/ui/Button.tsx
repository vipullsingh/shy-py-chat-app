import { ActivityIndicator, Pressable, View, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export type ButtonKind = 'primary' | 'soft' | 'outline' | 'ghost' | 'danger' | 'dangerSoft' | 'glass';

export type ButtonProps = {
  label: string;
  onPress?: () => void;
  kind?: ButtonKind;
  icon?: IconName;
  /** Height in points. 52 (default) for main actions, 44 or 36 for inline ones. */
  height?: number;
  loading?: boolean;
  disabled?: boolean;
  /** Stretch to the parent's width (default true for height >= 48). */
  full?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: ViewStyle;
  testID?: string;
};

export function Button({ label, onPress, kind = 'primary', icon, height = 52, loading, disabled, full, accessibilityLabel, accessibilityHint, style, testID }: ButtonProps) {
  const { c, isDark } = useTheme();
  const kinds: Record<ButtonKind, { bg: string; fg: string; border?: string }> = {
    primary: { bg: c.primary, fg: c.primaryInk },
    soft: { bg: c.primarySoft, fg: c.primaryText },
    outline: { bg: c.surface, fg: c.ink, border: c.line },
    ghost: { bg: 'transparent', fg: c.primaryText },
    danger: { bg: c.danger, fg: isDark ? '#2A0710' : '#FFFFFF' },
    dangerSoft: { bg: c.dangerSoft, fg: c.dangerInk },
    glass: { bg: 'rgba(255,255,255,0.14)', fg: '#FFFFFF' },
  };
  const k = kinds[kind];
  const inactive = disabled || loading;
  const size = height >= 48 ? 16 : 14;
  const stretch = full ?? height >= 48;
  // Solid buttons sit on a hard "sticker" shadow instead of a soft blur (design/src/kit.mjs btn).
  const sticker = (kind === 'primary' || kind === 'danger') && height >= 44;
  return (
    <Pressable
      testID={testID}
      onPress={inactive ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      // Buttons shorter than 44pt still get a 44pt touch target.
      hitSlop={height < 44 ? (44 - height) / 2 : undefined}
      style={({ pressed }) => [
        {
          height,
          borderRadius: height / 2,
          backgroundColor: k.bg,
          borderWidth: sticker || k.border ? 1.5 : 0,
          borderColor: sticker ? c.shadow : k.border,
          marginBottom: sticker ? 4 : 0,
          boxShadow: sticker ? `0px 4px 0px ${c.shadow}` : undefined,
          paddingHorizontal: height >= 48 ? 20 : 14,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          alignSelf: stretch ? 'stretch' : 'flex-start',
          opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
          // Always an array: clearing a transform back to undefined crashes the native style diff.
          transform: [{ translateY: sticker && pressed ? 2 : 0 }],
        },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={k.fg} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={size + 6} color={k.fg} /> : null}
          <Text numberOfLines={1} style={{ fontSize: size, lineHeight: size * 1.35, fontWeight: '600', color: k.fg }}>
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

export type IconButtonProps = {
  icon: IconName;
  /** Required: what the button does, for screen readers. */
  label: string;
  onPress?: () => void;
  size?: number;
  color?: string;
  /** Draw a filled circle behind the icon. */
  bg?: string;
  /** Red dot for something new. */
  dot?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
};

/** A round icon-only button with a 44pt target. */
export function IconButton({ icon, label, onPress, size = 24, color, bg, dot, disabled, style }: IconButtonProps) {
  const { c } = useTheme();
  const box = Math.max(44, size + 20);
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [{ width: box, height: box, borderRadius: box / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.6 : 1 }, style]}>
      <Icon name={icon} size={size} color={color ?? c.ink} />
      {dot ? <View style={{ position: 'absolute', top: 8, right: 8, width: 10, height: 10, borderRadius: 5, backgroundColor: c.danger, borderWidth: 1.5, borderColor: c.bg }} /> : null}
    </Pressable>
  );
}
