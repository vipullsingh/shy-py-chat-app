// The bottom navigation: a glass pill that floats over the content instead of sitting welded to
// the bottom edge (design: any tabbed screen, e.g. H1).
//
// It is absolutely positioned, so it takes no room in the layout: every tab screen pads its own
// scroll content with useTabBarSpace(), and the call overlays and toasts stack above it.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { useReduceMotion } from '@/lib/a11y';
import { TAB_BAR_HEIGHT, useTabBarBottom } from '@/lib/layout';
import { useConfig } from '@/state/auth';
import { useTabBadges, type TabBadge } from '@/state/badges';
import { bar, border, motion, useTheme } from '@/theme';
import { Icon, Text, type IconName } from '@/ui';

import { GlassPill, GlassSurface, liquidGlass } from './GlassSurface';

export type NavTabKey = 'home' | 'carousel' | 'clubs' | 'chats' | 'profile';

export const NAV_TABS: { route: string; key: NavTabKey; icon: IconName }[] = [
  { route: 'index', key: 'home', icon: 'home' },
  { route: 'carousel', key: 'carousel', icon: 'cards' },
  { route: 'clubs', key: 'clubs', icon: 'users' },
  { route: 'chats', key: 'chats', icon: 'chat' },
  { route: 'profile', key: 'profile', icon: 'user' },
];

export type TabBarProps = {
  state: { index: number; routes: { key: string; name: string }[] };
  emitter: { emit: (e: { type: 'tabPress' | 'tabLongPress'; target: string; canPreventDefault?: boolean }) => { defaultPrevented: boolean } };
  navigateToTab: (routeKey: string) => void;
};

const INNER = TAB_BAR_HEIGHT - bar.pad * 2;

/** The lozenge that slides under the selected tab. It is the only thing in the bar that moves. */
function Selected({ index, width }: { index: number; width: number }) {
  const { c } = useTheme();
  const still = useReduceMotion();
  const x = useSharedValue(index * width);
  useEffect(() => {
    const to = index * width;
    // A spring that settles rather than wobbles; with "reduce motion" it crossfades in place.
    x.value = still ? withTiming(to, { duration: motion.fast }) : withSpring(to, { damping: 18, stiffness: 190, mass: 0.7 });
  }, [index, width, still, x]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  if (!width) return null;
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: bar.pad, top: bar.pad, width, height: INNER }, style]}>
      <GlassPill radius={INNER / 2} tint={c.primarySoft} style={{ flex: 1 }} />
    </Animated.View>
  );
}

function Badge({ badge }: { badge: TabBadge }) {
  const { c } = useTheme();
  if (badge === 'dot') return <View style={{ position: 'absolute', top: -2, right: -4, width: 10, height: 10, borderRadius: 5, backgroundColor: c.danger, borderWidth: border.thin, borderColor: c.bg }} />;
  if (typeof badge === 'number' && badge > 0)
    return (
      <View style={{ position: 'absolute', top: -6, right: -12, minWidth: 18, height: 16, borderRadius: 8, paddingHorizontal: 4, backgroundColor: c.danger, alignItems: 'center', justifyContent: 'center' }}>
        <Text weight="bold" allowFontScaling={false} style={{ fontSize: 10, lineHeight: 13, color: '#FFFFFF' }}>
          {badge > 99 ? '99+' : badge}
        </Text>
      </View>
    );
  return null;
}

export function FloatingTabBar({ state, emitter, navigateToTab }: TabBarProps) {
  const { c } = useTheme();
  const { t } = useTranslation();
  const bottom = useTabBarBottom();
  // Clubs are a later release: the tab is hidden until the server turns the feature on.
  const clubsOn = useConfig().features?.clubs !== false;
  const badges = useTabBadges();
  const [itemWidth, setItemWidth] = useState(0);

  const shown = state.routes.map((route, index) => ({ route, index, tab: NAV_TABS.find((x) => x.route === route.name) })).filter((x): x is { route: { key: string; name: string }; index: number; tab: (typeof NAV_TABS)[number] } => !!x.tab && !(x.tab.key === 'clubs' && !clubsOn));
  const selected = Math.max(
    0,
    shown.findIndex((x) => x.index === state.index),
  );

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: bar.inset, right: bar.inset, bottom }}>
      <View
        // The lift that makes it read as floating. Hard sticker shadows belong on buttons; a bar
        // hovering over moving content needs the soft one, as Apple's own does. Liquid Glass casts
        // its own shadow, so ours would only double it there.
        style={{
          borderRadius: TAB_BAR_HEIGHT / 2,
          shadowColor: liquidGlass ? undefined : c.shadow,
          shadowOpacity: liquidGlass ? 0 : bar.shadowOpacity,
          shadowRadius: bar.shadowRadius,
          shadowOffset: { width: 0, height: bar.shadowY },
          elevation: Platform.OS === 'android' ? 8 : 0,
          backgroundColor: Platform.OS === 'android' ? c.barFillFlat : undefined,
        }}>
        <GlassSurface radius={TAB_BAR_HEIGHT / 2} behind={<Selected index={selected} width={itemWidth} />}>
          <View accessibilityRole="tablist" style={{ flexDirection: 'row', height: TAB_BAR_HEIGHT, padding: bar.pad }} onLayout={(e) => setItemWidth((e.nativeEvent.layout.width - bar.pad * 2) / Math.max(1, shown.length))}>
            {shown.map(({ route, index, tab }) => {
              const on = state.index === index;
              const label = t(`common:tabs.${tab.key}`);
              const badge: TabBadge = badges[tab.key];
              return (
                <Pressable
                  key={route.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={badge ? `${label}, ${typeof badge === 'number' ? `${badge} new` : 'new activity'}` : label}
                  onPress={() => {
                    const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                    if (!on && !event.defaultPrevented) navigateToTab(route.key);
                  }}
                  onLongPress={() => {
                    emitter.emit({ type: 'tabLongPress', target: route.key });
                  }}
                  style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 }}>
                  <View>
                    <Icon name={tab.icon} size={22} color={on ? c.primary : c.ink2} strokeWidth={on ? 2.3 : 2} />
                    <Badge badge={badge} />
                  </View>
                  <Text variant="micro" weight={on ? 'bold' : 'medium'} color={on ? 'primaryText' : 'ink2'} numberOfLines={1} maxFontSizeMultiplier={1.3}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </GlassSurface>
      </View>
    </View>
  );
}
