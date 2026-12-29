// The five tabs. The bar itself floats over the content: src/features/nav/FloatingTabBar.tsx
// (design: any tabbed screen, e.g. H1).
import { Tabs } from 'expo-router/js-tabs';

import { FloatingTabBar, NAV_TABS, type TabBarProps } from '@/features/nav/FloatingTabBar';

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <FloatingTabBar {...(props as unknown as TabBarProps)} />}>
      {NAV_TABS.map((tab) => (
        <Tabs.Screen key={tab.route} name={tab.route} />
      ))}
    </Tabs>
  );
}
