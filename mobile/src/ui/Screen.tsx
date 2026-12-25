import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';

export type ScreenProps = {
  children: ReactNode;
  /** Fixed content above the body, usually a <TopBar>. */
  header?: ReactNode;
  /** Fixed content under the body (main button, input bar). Gets bottom safe-area padding. */
  footer?: ReactNode;
  /** Wrap the body in a ScrollView. */
  scroll?: boolean;
  /** Horizontal padding for the body (default 0: screens choose their own; use `padded` for the standard 20). */
  padded?: boolean;
  /** 'night' and 'brand' are full-bleed gradients with light status bar text. */
  bg?: 'default' | 'surface' | 'night' | 'brand';
  /** Which safe-area edges this screen handles. Tab screens leave out 'bottom'. */
  edges?: readonly ('top' | 'bottom')[];
  /** Pull to refresh (only with `scroll`). */
  onRefresh?: () => void;
  refreshing?: boolean;
  /** Push content up when the keyboard opens (default true). */
  keyboard?: boolean;
  contentStyle?: ViewStyle;
  style?: ViewStyle;
  testID?: string;
};

/** Base of every screen: background, safe areas, optional scrolling and keyboard avoidance. */
export function Screen({ children, header, footer, scroll, padded, bg = 'default', edges = ['top', 'bottom'], onRefresh, refreshing, keyboard = true, contentStyle, style, testID }: ScreenProps) {
  const { c, isDark, night, brandGradient } = useTheme();
  const insets = useSafeAreaInsets();
  const gradient = bg === 'night' ? ([night.top, night.bottom] as const) : bg === 'brand' ? brandGradient : null;
  const pad: ViewStyle = { paddingHorizontal: padded ? 20 : 0 };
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
      {footer ? <View style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: (edges.includes('bottom') ? insets.bottom : 0) + 12 }}>{footer}</View> : edges.includes('bottom') ? <View style={{ height: insets.bottom }} /> : null}
    </View>
  );
  return (
    <View testID={testID} style={[{ flex: 1, backgroundColor: bg === 'surface' ? c.surface : c.bg }, style]}>
      <StatusBar style={gradient || isDark ? 'light' : 'dark'} />
      {gradient ? <LinearGradient colors={gradient} start={bg === 'brand' ? { x: 0, y: 0 } : { x: 0.5, y: 0 }} end={bg === 'brand' ? { x: 1, y: 1 } : { x: 0.5, y: 1 }} style={{ position: 'absolute', inset: 0 }} /> : null}
      {keyboard ? (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {inner}
        </KeyboardAvoidingView>
      ) : (
        inner
      )}
    </View>
  );
}
