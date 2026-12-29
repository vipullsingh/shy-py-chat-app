import { useState, type ComponentRef, type Ref } from 'react';
import { Pressable, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';

import { border, control, fontFamily, useTheme } from '@/theme';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export type FieldProps = Omit<TextInputProps, 'style'> & {
  label?: string;
  /** Error text. Also turns the border red and is announced to screen readers. */
  error?: string | null;
  /** Helper text under the field (hidden while an error shows). */
  help?: string;
  /** Leading icon. */
  icon?: IconName;
  /** Trailing icon, e.g. `down` for pickers or `close` to clear. */
  rightIcon?: IconName;
  onRightPress?: () => void;
  rightLabel?: string;
  /** Show "12/280" using `value.length` and `maxLength`. */
  counter?: boolean;
  /** Render as a button that opens a picker instead of a keyboard. */
  onPress?: () => void;
  /** Minimum height. `control.field` single line, `control.fieldMultiline` for multiline. */
  height?: number;
  style?: ViewStyle;
  inputRef?: Ref<ComponentRef<typeof TextInput>>;
};

export function Field({ label, error, help, icon, rightIcon, onRightPress, rightLabel, counter, onPress, height, style, inputRef, multiline, value, maxLength, onFocus, onBlur, placeholder, ...rest }: FieldProps) {
  const { c, radius } = useTheme();
  const [focused, setFocused] = useState(false);
  const h = height ?? (multiline ? control.fieldMultiline : control.field);
  const lineColor = error ? c.danger : focused ? c.primary : c.line;
  const box: ViewStyle = { minHeight: h, borderRadius: radius.field, backgroundColor: c.surface, borderWidth: error || focused ? border.control : border.hairline, borderColor: lineColor, paddingHorizontal: 12, flexDirection: 'row', alignItems: multiline ? 'flex-start' : 'center', gap: 10 };
  const right = rightIcon ? (
    onRightPress ? (
      <Pressable onPress={onRightPress} hitSlop={12} accessibilityRole="button" accessibilityLabel={rightLabel ?? rightIcon}>
        <Icon name={rightIcon} size={20} color={c.ink3} />
      </Pressable>
    ) : (
      <Icon name={rightIcon} size={20} color={c.ink3} />
    )
  ) : null;

  return (
    <View style={style}>
      {label ? (
        <Text variant="label" color="ink2" style={{ marginBottom: 6, marginLeft: 2 }}>
          {label}
        </Text>
      ) : null}
      {onPress ? (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label ? `${label}: ${value || placeholder || ''}` : (value ?? placeholder)} style={box}>
          {icon ? <Icon name={icon} size={20} color={c.ink3} /> : null}
          <Text style={{ flex: 1 }} color={value ? 'ink' : 'ink3'} numberOfLines={1}>
            {value || placeholder}
          </Text>
          {right}
        </Pressable>
      ) : (
        <View style={box}>
          {icon ? (
            <View style={{ marginTop: multiline ? 14 : 0 }}>
              <Icon name={icon} size={20} color={c.ink3} />
            </View>
          ) : null}
          <TextInput
            ref={inputRef}
            value={value}
            maxLength={maxLength}
            multiline={multiline}
            placeholder={placeholder}
            placeholderTextColor={c.ink3}
            selectionColor={c.primary}
            accessibilityLabel={label ?? placeholder}
            maxFontSizeMultiplier={2}
            {...rest}
            onFocus={(e) => {
              setFocused(true);
              onFocus?.(e);
            }}
            onBlur={(e) => {
              setFocused(false);
              onBlur?.(e);
            }}
            style={{ flex: 1, color: c.ink, fontFamily: fontFamily.regular, fontSize: 15, paddingVertical: multiline ? 14 : 0, minHeight: multiline ? h - 4 : h - 4, textAlignVertical: multiline ? 'top' : 'center' }}
          />
          {right}
        </View>
      )}
      {error || help || (counter && maxLength) ? (
        <View style={{ flexDirection: 'row', marginTop: 6, marginHorizontal: 2, gap: 8 }}>
          <Text variant="caption" color={error ? 'danger' : 'ink3'} style={{ flex: 1 }} accessibilityLiveRegion={error ? 'polite' : 'none'}>
            {error ? `⚠ ${error}` : (help ?? '')}
          </Text>
          {counter && maxLength ? (
            <Text variant="caption" color="ink3">
              {(value ?? '').length}/{maxLength}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
