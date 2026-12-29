// The glass behind the floating navigation (and anything else that later floats over content).
//
// Three steps down, in this order:
//   1. iOS 26 and newer: Apple's Liquid Glass (`expo-glass-effect`), which refracts and specularly
//      highlights whatever scrolls underneath. Nothing else looks like it, so nothing else tries.
//   2. Older iOS and the web: `expo-blur`, a real backdrop blur.
//   3. Android: an all but opaque fill, no blur. The Dimezis blur can only blur the inside of a
//      <BlurTargetView>, and the screens under a tab bar are not ours to wrap — and a live blur on
//      a mid-range phone costs more than the look is worth.
//   4. "Reduce transparency" on: a solid fill, no blur at all.
//
// Legibility never rests on the blur: `barFill` on its own already carries AA contrast for the
// icons and labels above it.
import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type ViewStyle } from 'react-native';

import { useReduceTransparency } from '@/lib/a11y';
import { bar, border, useTheme } from '@/theme';

export type GlassSurfaceProps = {
  children: ReactNode;
  radius: number;
  style?: ViewStyle;
};

/** True when the platform draws real Liquid Glass, so callers can drop their own tint. */
const liquid = Platform.OS === 'ios' && isLiquidGlassAvailable();

export function GlassSurface({ children, radius, style }: GlassSurfaceProps) {
  const { c, isDark } = useTheme();
  const flat = useReduceTransparency();
  const shape: ViewStyle = { borderRadius: radius, overflow: 'hidden', borderWidth: border.hairline, borderColor: c.barLine };

  // The specular edge: brightest in the middle of the top edge, gone at both corners.
  const sheen = <LinearGradient colors={['transparent', c.barSheen, 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ position: 'absolute', top: 0, left: radius / 2, right: radius / 2, height: border.hairline }} pointerEvents="none" />;

  if (flat) {
    return <View style={[shape, { backgroundColor: c.surface }, style]}>{children}</View>;
  }
  if (liquid) {
    return (
      <GlassView glassEffectStyle="regular" isInteractive colorScheme={isDark ? 'dark' : 'light'} style={[shape, style]}>
        {children}
      </GlassView>
    );
  }
  if (Platform.OS === 'android') {
    // Nothing blurs the backdrop here, so the fill has to be all but opaque: a see-through bar
    // with nothing smearing what is behind it just leaves text ghosting through the labels.
    return (
      <View style={[shape, { backgroundColor: c.barFillFlat }, style]}>
        {sheen}
        {children}
      </View>
    );
  }
  return (
    <BlurView intensity={bar.blur} tint={isDark ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'} style={[shape, style]}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: c.barFill }]} pointerEvents="none" />
      {sheen}
      {children}
    </BlurView>
  );
}
