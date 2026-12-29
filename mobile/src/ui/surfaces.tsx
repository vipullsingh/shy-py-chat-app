import { Children, type ReactNode } from 'react';
import { Pressable, View, type ViewProps, type ViewStyle } from 'react-native';

import { border, control, useTheme } from '@/theme';

import { Avatar } from './Avatar';
import { Tag, type TagTone } from './chips';
import { Toggle } from './controls';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export type CardProps = ViewProps & {
  onPress?: () => void;
  onLongPress?: () => void;
  /** Inner padding (default 14). */
  padding?: number;
  /** 'accent' is the promoted-topic look, 'soft' and 'muted' are borderless tints. */
  tone?: 'default' | 'accent' | 'soft' | 'muted' | 'good' | 'danger';
  accessibilityLabel?: string;
};

export function Card({ onPress, onLongPress, padding = 14, tone = 'default', style, children, accessibilityLabel, ...rest }: CardProps) {
  const { c, radius } = useTheme();
  const tones: Record<NonNullable<CardProps['tone']>, { bg: string; border?: string }> = {
    default: { bg: c.surface, border: c.line },
    accent: { bg: c.accentSoft, border: c.accent },
    soft: { bg: c.primarySoft },
    muted: { bg: c.surface2 },
    good: { bg: c.goodSoft },
    danger: { bg: c.dangerSoft },
  };
  const k = tones[tone];
  const box: ViewStyle = { borderRadius: radius.card, backgroundColor: k.bg, borderWidth: k.border ? border.hairline : 0, borderColor: k.border, padding };
  if (!onPress && !onLongPress)
    return (
      <View {...rest} style={[box, style]}>
        {children}
      </View>
    );
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={({ pressed }) => [box, { opacity: pressed ? 0.85 : 1 }, style as ViewStyle]}>
      {children}
    </Pressable>
  );
}

export function SectionLabel({ children, right, style }: { children: string; right?: ReactNode; style?: ViewStyle }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, marginHorizontal: 6 }, style]}>
      <Text variant="caption" weight="bold" color="ink2" style={{ letterSpacing: 0.6, textTransform: 'uppercase' }} accessibilityRole="header">
        {children}
      </Text>
      {right}
    </View>
  );
}

/** Settings-style card that holds ListRow children and draws the dividers between them. */
export function ListGroup({ label, children, style }: { label?: string; children: ReactNode; style?: ViewStyle }) {
  const { c, radius } = useTheme();
  const rows = Children.toArray(children);
  return (
    <View style={style}>
      {label ? <SectionLabel>{label}</SectionLabel> : null}
      <View style={{ borderRadius: radius.card, backgroundColor: c.surface, borderWidth: border.hairline, borderColor: c.line, overflow: 'hidden' }}>
        {rows.map((row, i) => (
          <View key={i}>
            {row}
            {i < rows.length - 1 ? <View style={{ height: 1, backgroundColor: c.line, marginLeft: 14 }} /> : null}
          </View>
        ))}
      </View>
    </View>
  );
}

export type ListRowProps = {
  title: string;
  sub?: string;
  icon?: IconName;
  /** Show a person's avatar instead of an icon. */
  avatar?: { name: string; uri?: string | null; online?: boolean };
  /** Text on the right, before the chevron. */
  value?: string;
  /** Small label after the title, e.g. "Plus". */
  tag?: string;
  tagTone?: TagTone;
  /** Renders a switch on the right. The whole row toggles it. */
  toggle?: boolean;
  onToggle?: (value: boolean) => void;
  onPress?: () => void;
  /** Hide the chevron on pressable rows. */
  chevron?: boolean;
  danger?: boolean;
  disabled?: boolean;
  /** Custom content on the right (buttons). */
  right?: ReactNode;
};

export function ListRow({ title, sub, icon, avatar, value, tag, tagTone = 'gold', toggle, onToggle, onPress, chevron, danger, disabled, right }: ListRowProps) {
  const { c } = useTheme();
  const isToggle = toggle !== undefined;
  const press = isToggle ? () => onToggle?.(!toggle) : onPress;
  const body = (
    <>
      {icon ? <Icon name={icon} size={control.icon} color={danger ? c.dangerInk : c.ink2} /> : null}
      {avatar ? <Avatar name={avatar.name} uri={avatar.uri} online={avatar.online} size={32} /> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text weight="medium" color={danger ? 'dangerInk' : 'ink'} style={{ flexShrink: 1 }}>
            {title}
          </Text>
          {tag ? <Tag label={tag} tone={tagTone} /> : null}
        </View>
        {sub ? (
          <Text variant="caption" color="ink2">
            {sub}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text variant="label" weight="regular" color="ink2" numberOfLines={1} style={{ maxWidth: '45%' }}>
          {value}
        </Text>
      ) : null}
      {right}
      {isToggle ? <View pointerEvents="none"><Toggle value={!!toggle} disabled={disabled} /></View> : null}
      {!isToggle && onPress && chevron !== false ? <Icon name="chev" size={18} color={c.ink3} /> : null}
    </>
  );
  const box: ViewStyle = { minHeight: sub ? control.rowSub : control.row, paddingHorizontal: 14, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 12, opacity: disabled ? 0.5 : 1 };
  if (!press) return <View style={box}>{body}</View>;
  return (
    <Pressable
      onPress={disabled ? undefined : press}
      accessibilityRole={isToggle ? 'switch' : 'button'}
      accessibilityLabel={[title, sub, value].filter(Boolean).join(', ')}
      accessibilityState={isToggle ? { checked: !!toggle, disabled: !!disabled } : { disabled: !!disabled }}
      style={({ pressed }) => [box, pressed && { backgroundColor: c.surface2 }]}>
      {body}
    </Pressable>
  );
}
