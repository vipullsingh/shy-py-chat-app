import { ActivityIndicator, Pressable, View, type ViewStyle } from 'react-native';

import { border, control, fontSize, screen, useTheme } from '@/theme';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export type ButtonKind = 'primary' | 'soft' | 'outline' | 'ghost' | 'danger' | 'dangerSoft' | 'glass';

export type ButtonProps = {
  label: string;
  onPress?: () => void;
  kind?: ButtonKind;
  icon?: IconName;
  /** Minimum height in points. `control.button` (default) for main actions, `control.buttonSmall` or 32 for inline ones.
   * The button grows past it when the label needs more room at large text sizes. */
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

export function Button({ label, onPress, kind = 'primary', icon, height = control.button, loading, disabled, full, accessibilityLabel, accessibilityHint, style, testID }: ButtonProps) {
  const { c } = useTheme();
  const kinds: Record<ButtonKind, { bg: string; fg: string; border?: string }> = {
    primary: { bg: c.primary, fg: c.primaryInk },
    soft: { bg: c.primarySoft, fg: c.primaryText },
    outline: { bg: c.surface, fg: c.ink, border: c.line },
    ghost: { bg: 'transparent', fg: c.primaryText },
    danger: { bg: c.danger, fg: c.dangerOn },
    dangerSoft: { bg: c.dangerSoft, fg: c.dangerInk },
    glass: { bg: 'rgba(255,255,255,0.14)', fg: '#FFFFFF' },
  };
  const k = kinds[kind];
  const inactive = disabled || loading;
  const size = height >= control.button ? fontSize.body : fontSize.label;
  const stretch = full ?? height >= control.button;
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
          // minHeight, not height: at 200% text a 36pt button needs ~38pt, and a fixed
          // height clips the label instead of growing.
          minHeight: height,
          paddingVertical: 6,
          borderRadius: height / 2,
          backgroundColor: k.bg,
          borderWidth: sticker || k.border ? border.thin : 0,
          borderColor: sticker ? c.shadow : k.border,
          marginBottom: sticker ? 3 : 0,
          boxShadow: sticker ? `0px 3px 0px ${c.shadow}` : undefined,
          paddingHorizontal: height >= control.button ? 16 : 12,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          alignSelf: stretch ? 'stretch' : 'flex-start',
          opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
          // Always an array. A transform that goes from an array to undefined crashes the New
          // Architecture prop diff in dev builds: undefined becomes null, and processTransform
          // calls null.forEach (react-native/Libraries/ReactNative/.../ReactNativeAttributePayload.js).
          transform: [{ translateY: sticker && pressed ? 2 : 0 }],
        },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={k.fg} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={size + 4} color={k.fg} /> : null}
          <Text weight="semibold" numberOfLines={1} style={{ fontSize: size, lineHeight: size * 1.35, color: k.fg }}>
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
export function IconButton({ icon, label, onPress, size = control.icon, color, bg, dot, disabled, style }: IconButtonProps) {
  const { c } = useTheme();
  // Never below the 44pt touch target, however small the glyph is.
  const box = Math.max(screen.touchTarget, size + 16);
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [{ width: box, height: box, borderRadius: box / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.6 : 1 }, style]}>
      <Icon name={icon} size={size} color={color ?? c.ink} />
      {dot ? <View style={{ position: 'absolute', top: 8, right: 8, width: 9, height: 9, borderRadius: 4.5, backgroundColor: c.danger, borderWidth: border.thin, borderColor: c.bg }} /> : null}
    </Pressable>
  );
}
