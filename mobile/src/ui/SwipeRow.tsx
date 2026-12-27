// A list row that reveals labelled actions when swiped towards the start (M1 chats, C8 call history).
// Swiping is a shortcut only: every action must also be reachable from the row's menu or long-press,
// so screen-reader and keyboard users lose nothing.
import { useRef, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

import { useTheme } from '@/theme';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export type SwipeAction = { key: string; icon: IconName; label: string; danger?: boolean; disabled?: boolean; onPress: () => void };

const ACTION_WIDTH = 76;

export function SwipeRow({ actions, children, enabled = true }: { actions: SwipeAction[]; children: ReactNode; enabled?: boolean }) {
  const { c } = useTheme();
  const ref = useRef<SwipeableMethods>(null);
  if (!actions.length) return <>{children}</>;
  return (
    <Swipeable
      ref={ref}
      enabled={enabled}
      friction={2}
      overshootRight={false}
      rightThreshold={ACTION_WIDTH / 2}
      renderRightActions={() => (
        <View style={{ flexDirection: 'row' }}>
          {actions.map((a) => (
            <Pressable
              key={a.key}
              disabled={a.disabled}
              onPress={() => {
                ref.current?.close();
                a.onPress();
              }}
              accessibilityRole="button"
              accessibilityLabel={a.label}
              accessibilityState={{ disabled: !!a.disabled }}
              style={({ pressed }) => ({ width: ACTION_WIDTH, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 4, backgroundColor: a.danger ? c.dangerSoft : c.surface2, opacity: a.disabled ? 0.5 : pressed ? 0.7 : 1 })}>
              <Icon name={a.icon} size={20} color={a.danger ? c.dangerInk : c.ink} />
              <Text variant="micro" weight="medium" align="center" numberOfLines={2} style={{ color: a.danger ? c.dangerInk : c.ink }}>
                {a.label}
              </Text>
            </Pressable>
          ))}
        </View>
      )}>
      <View style={{ backgroundColor: c.bg }}>{children}</View>
    </Swipeable>
  );
}
