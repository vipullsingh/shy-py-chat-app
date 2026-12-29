// The glass behind the floating navigation (and anything else that later floats over content).
//
// Four steps down, in this order:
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
//
// Two rules Apple's material has that an ordinary blurred view does not:
//   - Glass cannot sample other glass. Pieces that sit on or beside each other have to share one
//     <GlassContainer>, which renders them in a single pass so they blend and merge instead of
//     flattening each other. `behind` is for exactly that: a glass piece under the content.
//   - Glass draws its own rim light and casts its own shadow. Our hairline border, our clipping and
//     the caller's drop shadow are all for the fallbacks, and would only muddy the real thing.
import { BlurView } from 'expo-blur';
import { GlassContainer, GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type ViewStyle } from 'react-native';

import { useReduceTransparency } from '@/lib/a11y';
import { bar, border, useTheme } from '@/theme';

export type GlassSurfaceProps = {
  children: ReactNode;
  radius: number;
  /** A glass piece drawn under the children, merged with the surface (e.g. a selection lozenge). */
  behind?: ReactNode;
  style?: ViewStyle;
};

/**
 * True when the platform draws real Liquid Glass, so callers can drop their own tint, border and
 * shadow. `isGlassEffectAPIAvailable` is the second half of the check on purpose: some iOS 26 betas
 * ship the components without the API behind them, and using them there crashes (expo#40911).
 */
export const liquidGlass = Platform.OS === 'ios' && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

export function GlassSurface({ children, radius, behind, style }: GlassSurfaceProps) {
  const { c, isDark } = useTheme();
  const flat = useReduceTransparency();
  const shape: ViewStyle = { borderRadius: radius, overflow: 'hidden', borderWidth: border.hairline, borderColor: c.barLine };

  // The specular edge: brightest in the middle of the top edge, gone at both corners.
  const sheen = <LinearGradient colors={['transparent', c.barSheen, 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ position: 'absolute', top: 0, left: radius / 2, right: radius / 2, height: border.hairline }} pointerEvents="none" />;

  if (flat) {
    return (
      <View style={[shape, { backgroundColor: c.surface }, style]}>
        {behind}
        {children}
      </View>
    );
  }
  if (liquidGlass) {
    // The surface is a sibling of `behind` rather than its parent, so the two merge in one pass.
    // No border and no clipping: the material's own rim is the edge, and cropping it flattens it.
    return (
      <GlassContainer spacing={bar.merge} style={[{ borderRadius: radius }, style]}>
        <GlassView glassEffectStyle="regular" isInteractive colorScheme={isDark ? 'dark' : 'light'} style={[StyleSheet.absoluteFill, { borderRadius: radius }]} />
        {behind}
        {children}
      </GlassContainer>
    );
  }
  if (Platform.OS === 'android') {
    // Nothing blurs the backdrop here, so the fill has to be all but opaque: a see-through bar
    // with nothing smearing what is behind it just leaves text ghosting through the labels.
    return (
      <View style={[shape, { backgroundColor: c.barFillFlat }, style]}>
        {sheen}
        {behind}
        {children}
      </View>
    );
  }
  return (
    <BlurView intensity={bar.blur} tint={isDark ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'} style={[shape, style]}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: c.barFill }]} pointerEvents="none" />
      {sheen}
      {behind}
      {children}
    </BlurView>
  );
}

/**
 * A glass lozenge to sit inside a <GlassSurface behind={…}>. On the real material it is a tinted
 * `clear` lens that merges with the surface under it; everywhere else it is the flat soft fill.
 */
export function GlassPill({ radius, tint, style }: { radius: number; tint: string; style?: ViewStyle }) {
  // `isLiquidGlassAvailable` stays true when the user has asked for less transparency, so the
  // surface's own check has to be repeated here or the pill keeps a material the bar has dropped.
  const flat = useReduceTransparency();
  if (liquidGlass && !flat) return <GlassView glassEffectStyle="clear" tintColor={tint} style={[{ borderRadius: radius }, style]} />;
  return <View style={[{ borderRadius: radius, backgroundColor: tint }, style]} />;
}
