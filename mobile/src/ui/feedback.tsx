import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Pressable, View, type DimensionValue, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TAB_BAR_SPACE } from '@/lib/layout';
import { useOnline } from '@/lib/online';
import { useUI } from '@/state/ui';
import { motion, useTheme } from '@/theme';

import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

/** Grey placeholder block. Loading states use skeletons, never a full-screen spinner. */
export function Skeleton({ width = '100%', height = 16, radius = 8, style }: { width?: DimensionValue; height?: number; radius?: number; style?: ViewStyle }) {
  const { c } = useTheme();
  const [pulse] = useState(() => new Animated.Value(0.5));
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([Animated.timing(pulse, { toValue: 1, duration: motion.pulse, useNativeDriver: true }), Animated.timing(pulse, { toValue: 0.5, duration: motion.pulse, useNativeDriver: true })]));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return <Animated.View accessibilityElementsHidden importantForAccessibility="no" style={[{ width, height, borderRadius: radius, backgroundColor: c.surface2, opacity: pulse }, style]} />;
}

/** A column of card-shaped skeletons for lists. */
export function SkeletonList({ count = 4, height = 96, style }: { count?: number; height?: number; style?: ViewStyle }) {
  return (
    <View style={[{ gap: 12, padding: 16 }, style]} accessible accessibilityLabel="Loading">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} height={height} radius={18} />
      ))}
    </View>
  );
}

export type EmptyStateProps = {
  icon?: IconName;
  title: string;
  /** Why the screen is empty. */
  message?: string;
  /** The one next action. */
  actionLabel?: string;
  onAction?: () => void;
  children?: ReactNode;
  style?: ViewStyle;
};

/** Empty screens explain why they are empty and offer one next action. */
export function EmptyState({ icon = 'chat', title, message, actionLabel, onAction, children, style }: EmptyStateProps) {
  const { c } = useTheme();
  return (
    <View style={[{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 10 }, style]}>
      <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center', marginBottom: 6 }}>
        <Icon name={icon} size={34} color={c.primaryText} />
      </View>
      <Text variant="heading" align="center">
        {title}
      </Text>
      {message ? (
        <Text color="ink2" align="center">
          {message}
        </Text>
      ) : null}
      {children}
      {actionLabel ? <Button label={actionLabel} onPress={onAction} kind="soft" height={44} full={false} style={{ alignSelf: 'center', marginTop: 8 }} /> : null}
    </View>
  );
}

/** Retry state, shown when loading fails or takes longer than 10 seconds. */
export function ErrorRetry({ title = "Couldn't load this", message = 'Check your connection and try again.', retryLabel = 'Try again', onRetry, style }: { title?: string; message?: string; retryLabel?: string; onRetry?: () => void; style?: ViewStyle }) {
  return <EmptyState icon="warn" title={title} message={message} actionLabel={onRetry ? retryLabel : undefined} onAction={onRetry} style={style} />;
}

/** "No connection" banner. Mounted once in the root layout. */
export function OfflineBanner({ label = 'No connection' }: { label?: string }) {
  const { c } = useTheme();
  const online = useOnline();
  const insets = useSafeAreaInsets();
  if (online) return null;
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="assertive" style={{ position: 'absolute', top: insets.top + 4, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, minHeight: 34, borderRadius: 17, backgroundColor: c.ink, zIndex: 50 }}>
      <Icon name="warn" size={16} color={c.bg} />
      <Text variant="label" style={{ color: c.bg }}>
        {label}
      </Text>
    </View>
  );
}

/**
 * Renders the toasts from the ui store. Mounted once in the root layout.
 * `bottomOffset` is how far above the window's bottom edge the toasts sit; the root layout
 * passes useToastBottom() so they clear the tab bar and the call bars instead of covering them.
 */
export function ToastHost({ bottomOffset }: { bottomOffset?: number } = {}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const toasts = useUI((s) => s.toasts);
  const dismiss = useUI((s) => s.dismissToast);
  if (!toasts.length) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 16, right: 16, bottom: bottomOffset ?? insets.bottom + TAB_BAR_SPACE + 8, gap: 8, zIndex: 60 }}>
      {toasts.map((t) => (
        <Pressable key={t.id} onPress={() => dismiss(t.id)} accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 16, backgroundColor: c.ink }}>
          <Icon name={t.tone === 'success' ? 'check' : t.tone === 'error' ? 'warn' : 'info'} size={20} color={c.bg} />
          <Text variant="label" weight="medium" size={14} style={{ flex: 1, color: c.bg }}>
            {t.message}
          </Text>
          {t.action ? (
            <Pressable
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={t.action.label}
              onPress={() => {
                t.action?.onPress();
                dismiss(t.id);
              }}>
              <Text variant="label" weight="bold" style={{ color: c.bg, textDecorationLine: 'underline' }}>
                {t.action.label}
              </Text>
            </Pressable>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}
