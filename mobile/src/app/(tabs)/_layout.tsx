// The five tabs with the ShyPy tab bar (design: any tabbed screen, e.g. H1).
import { Tabs } from 'expo-router/js-tabs';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TAB_BAR_HEIGHT } from '@/lib/layout';
import { useConfig } from '@/state/auth';
import { useTabBadges, type TabBadge } from '@/state/badges';
import { useTheme } from '@/theme';
import { Icon, Text, type IconName } from '@/ui';

const TABS: { route: string; key: 'home' | 'carousel' | 'clubs' | 'chats' | 'profile'; icon: IconName }[] = [
  { route: 'index', key: 'home', icon: 'home' },
  { route: 'carousel', key: 'carousel', icon: 'cards' },
  { route: 'clubs', key: 'clubs', icon: 'users' },
  { route: 'chats', key: 'chats', icon: 'chat' },
  { route: 'profile', key: 'profile', icon: 'user' },
];




type BarProps = { state: { index: number; routes: { key: string; name: string }[] }; navigation: { emit: (e: { type: 'tabPress'; target: string; canPreventDefault: true }) => { defaultPrevented: boolean }; navigate: (name: string) => void } };

function TabBar({ state, navigation }: BarProps) {
  const { c } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  // Clubs are a later release: the tab is hidden until the server turns the feature on.
  const clubsOn = useConfig().features?.clubs !== false;
  const badges = useTabBadges();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: c.surface, borderTopWidth: 1, borderTopColor: c.line, paddingBottom: insets.bottom, height: TAB_BAR_HEIGHT + insets.bottom }}>
      {state.routes.map((route, index) => {
        const tab = TABS.find((x) => x.route === route.name);
        if (!tab || (tab.key === 'clubs' && !clubsOn)) return null;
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
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!on && !event.defaultPrevented) navigation.navigate(route.name);
            }}
            style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 }}>
            <View>
              <Icon name={tab.icon} size={24} color={on ? c.primary : c.ink3} strokeWidth={on ? 2.3 : 2} />
              {badge === 'dot' ? <View style={{ position: 'absolute', top: -2, right: -4, width: 10, height: 10, borderRadius: 5, backgroundColor: c.danger, borderWidth: 1.5, borderColor: c.surface }} /> : null}
              {typeof badge === 'number' && badge > 0 ? (
                <View style={{ position: 'absolute', top: -6, right: -12, minWidth: 18, height: 16, borderRadius: 8, paddingHorizontal: 4, backgroundColor: c.danger, alignItems: 'center', justifyContent: 'center' }}>
                  <Text allowFontScaling={false} style={{ fontSize: 10, lineHeight: 13, fontWeight: '700', color: '#FFFFFF' }}>
                    {badge > 99 ? '99+' : badge}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text variant="micro" weight={on ? 'bold' : 'medium'} color={on ? 'primaryText' : 'ink2'} numberOfLines={1} maxFontSizeMultiplier={1.3}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <TabBar {...(props as unknown as BarProps)} />}>
      {TABS.map((tab) => (
        <Tabs.Screen key={tab.route} name={tab.route} />
      ))}
    </Tabs>
  );
}
