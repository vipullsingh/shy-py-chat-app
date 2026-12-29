import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Easing, Keyboard, Platform, RefreshControl, ScrollView, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { screen as screenTokens, useTheme } from '@/theme';

export type ScreenProps = {
  children: ReactNode;
  /** Fixed content above the body, usually a <TopBar>. */
  header?: ReactNode;
  /** Fixed content under the body (main button, input bar). Gets bottom safe-area padding. */
  footer?: ReactNode;
  /** Wrap the body in a ScrollView. */
  scroll?: boolean;
  /** Horizontal padding for the body (default 0: screens choose their own; `padded` uses the standard side margin). */
  padded?: boolean;
  /** 'night' and 'brand' are full-bleed gradients with light status bar text. */
  bg?: 'default' | 'surface' | 'night' | 'brand';
  /** Full-bleed art behind everything (photo + scrim). Drawn over the background, under the content. */
  backdrop?: ReactNode;
  /** Which safe-area edges this screen handles. Tab screens leave out 'bottom'. */
  edges?: readonly ('top' | 'bottom')[];
  /**
   * This route is presented as a modal (`presentation: 'modal'` in the Stack). On iOS the sheet
   * already starts below the status bar, so the top inset on top of it is dead space above the
   * header. Android shows these full screen, so there it keeps the inset.
   */
  modal?: boolean;
  /** Pull to refresh (only with `scroll`). */
  onRefresh?: () => void;
  refreshing?: boolean;
  /**
   * Push content up when the keyboard opens (default true). Needed on Android too: the app is
   * edge-to-edge, so the window is not resized for the keyboard and a footer would stay under it.
   */
  keyboard?: boolean;
  contentStyle?: ViewStyle;
  style?: ViewStyle;
  testID?: string;
};

/**
 * How much of the app the keyboard covers, as a value that animates with it, plus whether it is up.
 *
 * `KeyboardAvoidingView` cannot do this job here. It measures its own frame with `onLayout`, which
 * is relative to its parent, and compares that against the keyboard's position on the *screen*. A
 * screen presented as an iOS modal (topic/new, club/new, plus) sits below the top of the window, so
 * that comparison comes out short by the modal's top offset and leaves the footer under the
 * keyboard. A screen always reaches the bottom of the window on both platforms, so the part the
 * keyboard covers is simply the keyboard's own height.
 *
 * That height spans the safe area too, so a footer must drop its bottom inset while the keyboard is
 * up or the gap is counted twice (~34pt of dead space). iOS has the `Will` events, Android `Did`.
 */
function useKeyboardInset(active: boolean): { inset: Animated.Value; up: boolean } {
  const [up, setUp] = useState(false);
  const [inset] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!active || Platform.OS === 'web') return;
    const ios = Platform.OS === 'ios';
    // Follow the keyboard's own curve on iOS; Android reports the move after the fact.
    const move = (to: number, duration?: number) =>
      Animated.timing(inset, { toValue: to, duration: duration || 250, easing: Easing.out(Easing.ease), useNativeDriver: false }).start();
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      setUp(true);
      move(e.endCoordinates.height, e.duration);
    });
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', (e) => {
      setUp(false);
      move(0, e.duration);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [active, inset]);
  return { inset, up };
}

/** True while the keyboard is up. For overlays that do their own keyboard avoidance. */
export function useKeyboardUp(active: boolean): boolean {
  return useKeyboardInset(active).up;
}

/** Base of every screen: background, safe areas, optional scrolling and keyboard avoidance. */
export function Screen({ children, header, footer, scroll, padded, bg = 'default', backdrop, edges = ['top', 'bottom'], modal, onRefresh, refreshing, keyboard = true, contentStyle, style, testID }: ScreenProps) {
  const { c, isDark, night, brandGradient } = useTheme();
  const insets = useSafeAreaInsets();
  const { inset: keyboardInset, up: keyboardUp } = useKeyboardInset(keyboard);
  const bottomInset = edges.includes('bottom') && !keyboardUp ? insets.bottom : 0;
  // An iOS modal sheet already clears the status bar: adding the inset would be dead space.
  const topInset = edges.includes('top') && !(modal && Platform.OS === 'ios') ? insets.top : 0;
  const gradient = bg === 'night' ? ([night.top, night.bottom] as const) : bg === 'brand' ? brandGradient : null;
  const pad: ViewStyle = { paddingHorizontal: padded ? screenTokens.margin : 0 };
  const body = scroll ? (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={[pad, { paddingBottom: 24 }, contentStyle]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={c.primary} colors={[c.primary]} /> : undefined}>
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1 }, pad, contentStyle]}>{children}</View>
  );
  const inner = (
    <Animated.View style={{ flex: 1, paddingTop: topInset, paddingBottom: keyboard ? keyboardInset : 0 }}>
      {header}
      {body}
      {footer ? <View style={{ paddingHorizontal: screenTokens.margin, paddingTop: 8, paddingBottom: bottomInset + 10 }}>{footer}</View> : edges.includes('bottom') ? <View style={{ height: bottomInset }} /> : null}
    </Animated.View>
  );
  return (
    <View testID={testID} style={[{ flex: 1, backgroundColor: bg === 'surface' ? c.surface : c.bg }, style]}>
      <StatusBar style={gradient || isDark ? 'light' : 'dark'} />
      {gradient ? <LinearGradient colors={gradient} start={bg === 'brand' ? { x: 0, y: 0 } : { x: 0.5, y: 0 }} end={bg === 'brand' ? { x: 1, y: 1 } : { x: 0.5, y: 1 }} style={{ position: 'absolute', inset: 0 }} /> : null}
      {backdrop}
      {inner}
    </View>
  );
}
