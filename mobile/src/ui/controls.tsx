import { Pressable, View, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

import { Icon } from './Icon';
import { Text } from './Text';

type BaseProps = {
  value: boolean;
  onChange?: (value: boolean) => void;
  disabled?: boolean;
  /** Screen-reader label. Required when no visible `label` is given. */
  accessibilityLabel?: string;
  style?: ViewStyle;
};

/** On / off switch. The knob position (not only colour) shows the state. */
export function Toggle({ value, onChange, disabled, accessibilityLabel, style }: BaseProps) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={disabled ? undefined : () => onChange?.(!value)}
      hitSlop={8}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled: !!disabled }}
      style={[{ width: 48, height: 28, borderRadius: 14, padding: 3, backgroundColor: value ? c.primary : c.ink3, opacity: disabled ? 0.4 : value ? 1 : 0.6, alignItems: value ? 'flex-end' : 'flex-start' }, style]}>
      <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: '#FFFFFF' }} />
    </Pressable>
  );
}

/** Checkbox with an optional text label to its right. */
export function Checkbox({ value, onChange, disabled, accessibilityLabel, label, style }: BaseProps & { label?: string }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={disabled ? undefined : () => onChange?.(!value)}
      hitSlop={10}
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ checked: value, disabled: !!disabled }}
      style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, opacity: disabled ? 0.45 : 1 }, style]}>
      <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: value ? c.primary : c.ink3, backgroundColor: value ? c.primary : c.surface, alignItems: 'center', justifyContent: 'center' }}>
        {value ? <Icon name="check" size={16} color={c.primaryInk} strokeWidth={2.6} /> : null}
      </View>
      {label ? (
        <Text weight="medium" style={{ flex: 1 }}>
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** Radio button with an optional label. Use one per option inside a list. */
export function Radio({ value, onChange, disabled, accessibilityLabel, label, style }: BaseProps & { label?: string }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={disabled ? undefined : () => onChange?.(true)}
      hitSlop={10}
      accessibilityRole="radio"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: value, disabled: !!disabled }}
      style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, opacity: disabled ? 0.45 : 1 }, style]}>
      <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: value ? c.primary : c.ink3, alignItems: 'center', justifyContent: 'center' }}>
        {value ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.primary }} /> : null}
      </View>
      {label ? <Text style={{ flex: 1 }}>{label}</Text> : null}
    </Pressable>
  );
}
