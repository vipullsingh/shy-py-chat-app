// Frosted panels over the sign-in photo (O2). Only the sign-in screen uses them: everywhere else
// the look stays flat (.claude/skills/shypy-design).
//
// Android only blurs what sits inside a <BlurTargetView>, and the ref of that view has to reach
// every panel, so <GlassScope> owns the ref and hands it down. One target for the whole screen is
// cheaper than one per panel, and `dimezisBlurViewSdk31Plus` skips the slow RenderScript path on
// Android 11 and below (it falls back to the tint alone, which still reads).
import { BlurTargetView, BlurView } from 'expo-blur';
import { Image, type ImageContentPosition, type ImageSource } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { createContext, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { Animated, Platform, StyleSheet, View, type ViewProps, type ViewStyle } from 'react-native';

import { border, glass, motion, night, useTheme } from '@/theme';

type TargetRef = RefObject<ComponentRef<typeof View> | null>;

const BlurTarget = createContext<TargetRef | null>(null);

/** Wraps a screen that mixes <PhotoBackdrop> with <Glass> panels. On a wide window (web, tablet) it
 * stays a phone-width column: stretched to the window, a photo is cropped to a strip of sleeves. */
export function GlassScope({ children }: { children: ReactNode }) {
  const ref = useRef<ComponentRef<typeof View> | null>(null);
  return (
    <BlurTarget.Provider value={ref}>
      <View style={{ flex: 1, alignItems: 'center', backgroundColor: night.bottom }}>
        <View style={{ flex: 1, width: '100%', maxWidth: glass.maxWidth }}>{children}</View>
      </View>
    </BlurTarget.Provider>
  );
}

/** The scrim runs this far past the photos, so a fractional height never shows as a hairline. */
const SEAM = 2;

export type BackdropPhoto = {
  source: ImageSource | number;
  /** Width divided by height of the file. */
  aspect: number;
  /** Which part to keep when the photo has to be cropped (default: the middle). */
  position?: ImageContentPosition;
};

/**
 * Photos for <Screen backdrop>, cross-faded by `index`. They fill the space above whatever covers
 * the bottom of the screen (`bottom`: its height), so no part of a picture is lost behind it, and
 * melt into plain night below. The scrim is darkest where text sits (the top bar and the foot of the
 * photo) and light over the faces. It keeps white text readable, so it is never optional.
 * Leave `bottom` undefined until it is measured: the photos wait rather than jump.
 */
export function PhotoBackdrop({ photos, index, bottom }: { photos: readonly BackdropPhoto[]; index: number; bottom?: number }) {
  const ref = useContext(BlurTarget);
  const [box, setBox] = useState({ width: 0, height: 0 });
  return (
    <BlurTargetView ref={ref ?? undefined} style={[StyleSheet.absoluteFill, { backgroundColor: night.bottom }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {bottom === undefined ? null : (
        <View style={[StyleSheet.absoluteFill, { bottom }]} onLayout={(e) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
          {photos.map((photo, i) => (
            <Photo key={i} {...photo} box={box} shown={i === index} />
          ))}
          <LinearGradient colors={glass.scrim} locations={[0, 0.22, 0.56, 0.82, 1]} style={[StyleSheet.absoluteFill, { bottom: -SEAM }]} />
        </View>
      )}
    </BlurTargetView>
  );
}

/**
 * One photo of the backdrop, faded in while its panel is the one on screen. It always shows its full
 * width from the top: a tall one is cropped to the space, a short one ends early and melts into night.
 */
function Photo({ source, aspect, position = 'center', box, shown }: BackdropPhoto & { box: { width: number; height: number }; shown: boolean }) {
  const natural = box.width / aspect;
  const short = natural < box.height;
  const opacity = useRef(new Animated.Value(shown ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(opacity, { toValue: shown ? 1 : 0, duration: motion.slow, useNativeDriver: true }).start();
  }, [shown, opacity]);
  return (
    <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: Math.min(natural, box.height), opacity }} pointerEvents="none">
      <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition={position} blurRadius={glass.photoBlur} transition={motion.slow} cachePolicy="memory-disk" />
      {short ? <LinearGradient colors={glass.fade} locations={[0.7, 1]} style={[StyleSheet.absoluteFill, { bottom: -SEAM }]} /> : null}
    </Animated.View>
  );
}

export type GlassProps = ViewProps & {
  children: ReactNode;
  /** Corner radius. Sheets 32, cards 22, pills take half their height. */
  radius?: number;
  /** Heavier blur and fill, for the panel that holds the buttons. */
  strong?: boolean;
  /** Draw the hairline edge (default true). */
  edge?: boolean;
  padding?: number;
  style?: ViewStyle;
};

/** A frosted panel. Legibility never depends on the blur: the tint and fill carry it on their own. */
export function Glass({ children, radius, strong, edge = true, padding, style, ...rest }: GlassProps) {
  const { radius: r } = useTheme();
  const target = useContext(BlurTarget);
  return (
    <BlurView
      {...rest}
      intensity={strong ? glass.blur : glass.blurSoft}
      tint="dark"
      blurTarget={target ?? undefined}
      blurMethod="dimezisBlurViewSdk31Plus"
      style={[
        {
          borderRadius: radius ?? r.card,
          overflow: 'hidden',
          borderWidth: edge ? border.hairline : 0,
          borderColor: glass.line,
          padding,
          // Web has no BlurTargetView: backdrop-filter does the work, and the fill below still
          // guarantees contrast where a browser does not support it.
          backgroundColor: Platform.OS === 'web' ? glass.fill : undefined,
        },
        style,
      ]}>
      {Platform.OS === 'web' ? null : <View style={[StyleSheet.absoluteFill, { backgroundColor: strong ? glass.fillStrong : glass.fill }]} pointerEvents="none" />}
      {children}
    </BlurView>
  );
}
