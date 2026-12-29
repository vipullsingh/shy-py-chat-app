import { Pressable, View, type ViewStyle } from 'react-native';

import { border, coinColors, control, useTheme } from '@/theme';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export type ChipTone = 'default' | 'soft' | 'good' | 'accent' | 'danger' | 'muted';

export type ChipProps = {
  label: string;
  active?: boolean;
  onPress?: () => void;
  icon?: IconName;
  tone?: ChipTone;
  height?: number;
  disabled?: boolean;
  style?: ViewStyle;
};

/** Selectable pill. Selected chips also get a check mark-free bold fill plus `selected` state for screen readers. */
export function Chip({ label, active, onPress, icon, tone = 'default', height = control.chip, disabled, style }: ChipProps) {
  const { c } = useTheme();
  const tones: Record<ChipTone, { bg: string; fg: string; border?: string }> = {
    default: active ? { bg: c.primary, fg: c.primaryInk } : { bg: c.surface, fg: c.ink, border: c.line },
    soft: { bg: c.primarySoft, fg: c.primaryText },
    good: { bg: c.goodSoft, fg: c.goodInk },
    accent: { bg: c.accentSoft, fg: c.accentInk },
    danger: { bg: c.dangerSoft, fg: c.dangerInk },
    muted: { bg: c.surface2, fg: c.ink2 },
  };
  const k = tones[tone];
  const body = (
    <>
      {icon ? <Icon name={icon} size={14} color={k.fg} /> : null}
      <Text variant="label" weight={active ? 'bold' : 'medium'} style={{ color: k.fg }} numberOfLines={1}>
        {label}
      </Text>
    </>
  );
  const box: ViewStyle = { minHeight: height, borderRadius: height / 2, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: k.bg, borderWidth: k.border ? border.hairline : 0, borderColor: k.border, opacity: disabled ? 0.45 : 1 };
  if (!onPress) return <View style={[box, style]}>{body}</View>;
  return (
    <Pressable onPress={disabled ? undefined : onPress} hitSlop={(44 - height) / 2} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: !!active, disabled: !!disabled }} style={[box, style]}>
      {body}
    </Pressable>
  );
}

export type ChipFlowProps<T extends string> = {
  options: readonly { value: T; label: string; icon?: IconName; disabled?: boolean }[];
  /** Selected values. */
  value: readonly T[];
  /** Called with the tapped value. The parent decides single or multi select. */
  onToggle?: (value: T) => void;
  height?: number;
  style?: ViewStyle;
};

/** Wrapping row of chips. */
export function ChipFlow<T extends string>({ options, value, onToggle, height, style }: ChipFlowProps<T>) {
  return (
    <View style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, style]}>
      {options.map((o) => (
        <Chip key={o.value} label={o.label} icon={o.icon} height={height} disabled={o.disabled} active={value.includes(o.value)} onPress={onToggle ? () => onToggle(o.value) : undefined} />
      ))}
    </View>
  );
}

export type TagTone = 'primary' | 'accent' | 'good' | 'danger' | 'soft' | 'muted' | 'gold';

/** Small label such as "Plus", "LIVE" or "Promoted". */
export function Tag({ label, tone = 'soft', icon, style }: { label: string; tone?: TagTone; icon?: IconName; style?: ViewStyle }) {
  const { c } = useTheme();
  const tones: Record<TagTone, [string, string]> = { primary: [c.primary, c.primaryInk], accent: [c.accentSoft, c.accentInk], good: [c.goodSoft, c.goodInk], danger: [c.danger, c.dangerOn], soft: [c.primarySoft, c.primaryText], muted: [c.surface2, c.ink2], gold: [coinColors.fill, coinColors.softInk] };
  const [bg, fg] = tones[tone];
  return (
    <View style={[{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 3, minHeight: control.tag, paddingHorizontal: 6, borderRadius: control.tag / 2, backgroundColor: bg }, style]}>
      {icon ? <Icon name={icon} size={10} color={fg} /> : null}
      <Text variant="micro" weight="bold" style={{ color: fg }}>
        {label}
      </Text>
    </View>
  );
}
