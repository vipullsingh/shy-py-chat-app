import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';

import { IconButton } from './Button';
import { Text } from './Text';

export type SheetProps = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  /** Element on the right of the title (e.g. a "Reset" link). A close button shows when omitted. */
  headerRight?: ReactNode;
  children: ReactNode;
  /** Fixed area under the content (main button). */
  footer?: ReactNode;
  /** Scroll the content when it is taller than the sheet (default true). */
  scroll?: boolean;
  /** Largest share of the screen height the sheet may take (default 0.9). */
  maxHeight?: number;
  /** Tapping the scrim closes the sheet (default true). */
  dismissable?: boolean;
  contentStyle?: ViewStyle;
};

/** Bottom sheet over a scrim. Used for Filters, Talk request, Gift picker, Voice games, menus. */
export function Sheet({ visible, onClose, title, headerRight, children, footer, scroll = true, maxHeight = 0.9, dismissable = true, contentStyle }: SheetProps) {
  const { c, radius } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable onPress={dismissable ? onClose : undefined} accessibilityRole="button" accessibilityLabel="Close" style={{ position: 'absolute', inset: 0, backgroundColor: c.scrim, opacity: c.scrimOpacity }} />
        <View accessibilityViewIsModal style={{ maxHeight: `${maxHeight * 100}%`, backgroundColor: c.surface, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingBottom: insets.bottom + 12 }}>
          <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.ink3, opacity: 0.5, marginTop: 10 }} />
          {title || headerRight ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 8, minHeight: 52 }}>
              <Text variant="title" size={20} style={{ flex: 1 }} accessibilityRole="header">
                {title ?? ''}
              </Text>
              {headerRight ?? <IconButton icon="close" label="Close" onPress={onClose} color={c.ink2} />}
            </View>
          ) : (
            <View style={{ height: 12 }} />
          )}
          {scroll ? (
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={[{ paddingHorizontal: 20, paddingBottom: 8 }, contentStyle]}>
              {children}
            </ScrollView>
          ) : (
            <View style={[{ paddingHorizontal: 20 }, contentStyle]}>{children}</View>
          )}
          {footer ? <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export type DialogProps = {
  visible: boolean;
  /** Called on Android back and scrim tap. Leave undefined for blocking dialogs. */
  onClose?: () => void;
  title?: string;
  message?: string;
  /** Icon or illustration above the title. */
  top?: ReactNode;
  /** Extra content between message and buttons (checkbox, field). */
  children?: ReactNode;
  /** Buttons, stacked. Put the main action first. */
  actions?: ReactNode;
};

/** Centred dialog for confirmations (Block, delete, update required). */
export function Dialog({ visible, onClose, title, message, top, children, actions }: DialogProps) {
  const { c } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 }}>
        <Pressable onPress={onClose} accessibilityElementsHidden importantForAccessibility="no" style={{ position: 'absolute', inset: 0, backgroundColor: c.scrim, opacity: c.scrimOpacity }} />
        <View accessibilityViewIsModal accessibilityRole="alert" style={{ width: '100%', maxWidth: 380, borderRadius: 26, backgroundColor: c.surface, padding: 24, gap: 12 }}>
          {top ? <View style={{ alignItems: 'center', marginBottom: 4 }}>{top}</View> : null}
          {title ? (
            <Text variant="title" size={20} align="center">
              {title}
            </Text>
          ) : null}
          {message ? (
            <Text color="ink2" align="center">
              {message}
            </Text>
          ) : null}
          {children}
          {actions ? <View style={{ gap: 8, marginTop: 8 }}>{actions}</View> : null}
        </View>
      </View>
    </Modal>
  );
}
