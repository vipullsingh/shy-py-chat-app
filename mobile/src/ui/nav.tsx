import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View, type ViewStyle } from 'react-native';

import { border, control, fontSize, screen, useTheme } from '@/theme';

import { IconButton } from './Button';
import type { IconName } from './Icon';
import { Text } from './Text';

export type SegmentsProps<T extends string> = {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  style?: ViewStyle;
};

/** Pill segmented control (For you / New / Faves). */
export function Segments<T extends string>({ options, value, onChange, style }: SegmentsProps<T>) {
  const { c } = useTheme();
  return (
    <View accessibilityRole="tablist" style={[{ flexDirection: 'row', minHeight: control.segment, borderRadius: control.segment / 2, backgroundColor: c.surface2, padding: 3 }, style]}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} hitSlop={{ top: 6, bottom: 6 }} accessibilityRole="tab" accessibilityLabel={o.label} accessibilityState={{ selected: on }} style={{ flex: 1, minHeight: control.segment - 6, borderRadius: (control.segment - 6) / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.surface : 'transparent' }}>
            <Text variant="label" weight={on ? 'bold' : 'medium'} color={on ? 'primaryText' : 'ink2'} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export type TabsProps<T extends string> = {
  options: readonly { value: T; label: string; count?: number }[];
  value: T;
  onChange: (value: T) => void;
  style?: ViewStyle;
};

/** Underlined tabs (Chats / Requests). The active tab is bold and underlined, not only coloured. */
export function Tabs<T extends string>({ options, value, onChange, style }: TabsProps<T>) {
  const { c } = useTheme();
  return (
    <View accessibilityRole="tablist" style={[{ flexDirection: 'row', borderBottomWidth: border.hairline, borderBottomColor: c.line }, style]}>
      {options.map((o) => {
        const on = o.value === value;
        const label = o.count !== undefined ? `${o.label} (${o.count})` : o.label;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: on }} style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Text weight={on ? 'bold' : 'medium'} color={on ? 'primaryText' : 'ink2'} numberOfLines={1}>
              {label}
            </Text>
            <View style={{ position: 'absolute', bottom: -1, width: 48, height: 3, borderRadius: 1.5, backgroundColor: on ? c.primary : 'transparent' }} />
          </Pressable>
        );
      })}
    </View>
  );
}

export type TopBarAction = { icon: IconName; label: string; onPress?: () => void; dot?: boolean } | { text: string; onPress?: () => void; disabled?: boolean };

export type TopBarProps = {
  title?: string;
  sub?: string;
  /** Show a back arrow (default: goes back). */
  back?: boolean;
  /** Show a close cross instead of back. */
  close?: boolean;
  onBack?: () => void;
  /** Big title for tab roots. */
  large?: boolean;
  /** Icon or text actions on the right, in reading order. */
  right?: TopBarAction[];
  /** Custom content instead of the title (e.g. a search field or an avatar header). */
  children?: ReactNode;
  /** Colour for icons and title, e.g. '#FFFFFF' on night backgrounds. */
  color?: string;
  style?: ViewStyle;
};

/** The standard top bar (`control.topBar` high). Put it at the top of a <Screen>. */
export function TopBar({ title, sub, back, close, onBack, large, right, children, color, style }: TopBarProps) {
  const { c } = useTheme();
  const col = color ?? c.ink;
  const goBack = onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')));
  return (
    <View style={[{ minHeight: control.topBar, flexDirection: 'row', alignItems: 'center', paddingLeft: back || close ? 4 : screen.margin, paddingRight: 6 }, style]}>
      {back || close ? <IconButton icon={close ? 'close' : 'back'} label={close ? 'Close' : 'Back'} onPress={goBack} color={col} /> : null}
      <View style={{ flex: 1, justifyContent: 'center' }}>
        {children ?? (
          <>
            {title ? (
              <Text variant={large ? 'display' : 'heading'} size={large ? fontSize.display - 2 : undefined} weight={large ? 'black' : 'bold'} style={{ color: col }} numberOfLines={1} accessibilityRole="header">
                {title}
              </Text>
            ) : null}
            {sub ? (
              <Text variant="caption" color="ink2" numberOfLines={1}>
                {sub}
              </Text>
            ) : null}
          </>
        )}
      </View>
      {right?.map((a, i) =>
        'icon' in a ? (
          <IconButton key={i} icon={a.icon} label={a.label} onPress={a.onPress} dot={a.dot} color={col} />
        ) : (
          <Pressable key={i} onPress={a.disabled ? undefined : a.onPress} hitSlop={10} accessibilityRole="button" accessibilityLabel={a.text} accessibilityState={{ disabled: !!a.disabled }} style={{ minHeight: 44, paddingHorizontal: 10, justifyContent: 'center', opacity: a.disabled ? 0.4 : 1 }}>
            <Text weight="semibold" color="primaryText">
              {a.text}
            </Text>
          </Pressable>
        ),
      )}
    </View>
  );
}
