// Small building blocks used by several call screens.
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Pressable, View, type ViewStyle } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { callsApi } from '@/api/calls';
import type { Lang } from '@/api/models';
import { useTheme } from '@/theme';
import { Icon, Text, type IconName } from '@/ui';

import { countdown } from './util';

/** Countdown ring for a talk request: the arc shrinks and the time is written inside. */
export function TimeRing({ secondsLeft, total, size = 44, label }: { secondsLeft: number; total: number; size?: number; label: string }) {
  const { c } = useTheme();
  const stroke = 3;
  const r = (size - stroke) / 2;
  const len = 2 * Math.PI * r;
  const part = Math.max(0, Math.min(1, total > 0 ? secondsLeft / total : 0));
  const urgent = secondsLeft <= 20;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessible accessibilityRole="timer" accessibilityLabel={label}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.line} strokeWidth={stroke} fill="none" />
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={urgent ? c.danger : c.primary} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${len} ${len}`} strokeDashoffset={len * (1 - part)} rotation={-90} origin={`${size / 2}, ${size / 2}`} />
      </Svg>
      <Text allowFontScaling={false} variant="micro" weight="bold" color={urgent ? 'dangerInk' : 'ink'}>
        {countdown(secondsLeft)}
      </Text>
    </View>
  );
}

/** Round translucent control on the night background (Mute, Speaker, Video…), with its label underneath. */
export function GlassControl({ icon, label, onPress, on, disabled, badge, danger, good, size = 56, a11yLabel }: { icon: IconName; label: string; onPress?: () => void; on?: boolean; disabled?: boolean; badge?: number; danger?: boolean; /** The "yes" action (accept a call). */ good?: boolean; size?: number; a11yLabel?: string }) {
  const { c, night } = useTheme();
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel ?? label}
      accessibilityState={{ disabled: !!disabled, selected: on }}
      style={({ pressed }) => ({ alignItems: 'center', gap: 6, minWidth: 64, flex: 1, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 })}>
      <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        <View style={{ position: 'absolute', inset: 0, backgroundColor: danger ? c.danger : good ? c.good : night.glass, opacity: danger || good || on ? 1 : 0.14 }} />
        <Icon name={icon} size={26} color={danger ? night.ink : on || good ? night.bottom : night.ink} />
      </View>
      {badge ? (
        <View style={{ position: 'absolute', top: -2, right: '18%', minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Text allowFontScaling={false} variant="micro" weight="bold" color="primaryInk">
            {badge > 9 ? '9+' : badge}
          </Text>
        </View>
      ) : null}
      <Text variant="caption" weight={on ? 'bold' : 'medium'} align="center" numberOfLines={2} style={{ color: night.ink2 }} maxFontSizeMultiplier={1.5}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Translucent pill on the night background (Report, Add to Faves, status notes). */
export function GlassPill({ icon, label, onPress, filled, style, tone }: { icon?: IconName; label: string; onPress?: () => void; filled?: boolean; style?: ViewStyle; tone?: 'warn' }) {
  const { c, night } = useTheme();
  const body = (
    <>
      <View style={{ position: 'absolute', inset: 0, borderRadius: 18, backgroundColor: tone === 'warn' ? c.accent : night.glass, opacity: tone === 'warn' ? 0.28 : 0.14 }} />
      {icon ? <Icon name={icon} size={18} color={night.ink} filled={filled} /> : null}
      <Text variant="label" style={{ color: night.ink, flexShrink: 1 }}>
        {label}
      </Text>
    </>
  );
  const box: ViewStyle = { minHeight: 36, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'center' };
  if (!onPress) return <View style={[box, style]}>{body}</View>;
  return (
    <Pressable onPress={onPress} hitSlop={6} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [box, { opacity: pressed ? 0.7 : 1 }, style]}>
      {body}
    </Pressable>
  );
}

/** A translucent card on the night background. */
export function GlassCard({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const { night } = useTheme();
  return (
    <View style={[{ borderRadius: 18, padding: 16, overflow: 'hidden' }, style]}>
      <View style={{ position: 'absolute', inset: 0, backgroundColor: night.glass, opacity: 0.12 }} />
      {children}
    </View>
  );
}

/** Lists from GET /meta that the call screens need (compliment tags, language names). */
export function useCallsMeta() {
  return useQuery({ queryKey: ['calls', 'meta'], queryFn: callsApi.meta, staleTime: Infinity, gcTime: Infinity });
}

/** "Hindi, English" from language codes, using the names in /meta when they have loaded. */
export function useLanguageNames(): (langs?: readonly Pick<Lang, 'code'>[] | null) => string {
  const { data } = useCallsMeta();
  return (langs) =>
    (langs ?? [])
      .slice(0, 3)
      .map((l) => data?.languages?.find((x) => x.code === l.code)?.name ?? l.code.toUpperCase())
      .join(', ');
}
