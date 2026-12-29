import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, View, type ViewStyle } from 'react-native';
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
 * True while the keyboard is up. `behavior="padding"` already pads for the whole keyboard frame,
 * safe-area inset included, so the footer must drop its own bottom inset or the gap is counted
 * twice (~34pt of dead space above the keyboard). iOS has the `Will` events, Android only `Did`.
 */
export function useKeyboardUp(active: boolean): boolean {
  const [up, setUp] = useState(false);
  useEffect(() => {
    if (!active || Platform.OS === 'web') return;
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => setUp(true));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setUp(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [active]);
  return up;
}

/** Base of every screen: background, safe areas, optional scrolling and keyboard avoidance. */
export function Screen({ children, header, footer, scroll, padded, bg = 'default', backdrop, edges = ['top', 'bottom'], onRefresh, refreshing, keyboard = true, contentStyle, style, testID }: ScreenProps) {
  const { c, isDark, night, brandGradient } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardUp = useKeyboardUp(keyboard);
  const bottomInset = edges.includes('bottom') && !keyboardUp ? insets.bottom : 0;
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
    <View style={{ flex: 1, paddingTop: edges.includes('top') ? insets.top : 0 }}>
      {header}
      {body}
      {footer ? <View style={{ paddingHorizontal: screenTokens.margin, paddingTop: 8, paddingBottom: bottomInset + 10 }}>{footer}</View> : edges.includes('bottom') ? <View style={{ height: bottomInset }} /> : null}
    </View>
  );
  return (
    <View testID={testID} style={[{ flex: 1, backgroundColor: bg === 'surface' ? c.surface : c.bg }, style]}>
      <StatusBar style={gradient || isDark ? 'light' : 'dark'} />
      {gradient ? <LinearGradient colors={gradient} start={bg === 'brand' ? { x: 0, y: 0 } : { x: 0.5, y: 0 }} end={bg === 'brand' ? { x: 1, y: 1 } : { x: 0.5, y: 1 }} style={{ position: 'absolute', inset: 0 }} /> : null}
      {backdrop}
      {keyboard ? (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
          {inner}
        </KeyboardAvoidingView>
      ) : (
        inner
      )}
    </View>
  );
}
