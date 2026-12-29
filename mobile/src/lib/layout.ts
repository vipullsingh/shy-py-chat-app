import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { bar, control } from '@/theme';

/** Height of the tab bar itself, without the gap under it or the safe-area inset. */
export const TAB_BAR_HEIGHT = control.tabBar;

/** The tab bar floats: this is the gap between its bottom edge and the safe area. */
export const TAB_BAR_GAP = bar.gap;

/**
 * How much room the floating tab bar takes above the bottom safe area. Nothing in the layout
 * reserves it (the bar is absolutely positioned over the content), so every tab screen has to pad
 * its scroll content by this much, and every floating overlay has to clear it.
 */
export const TAB_BAR_SPACE = TAB_BAR_HEIGHT + TAB_BAR_GAP;

/** Height of one floating overlay bar (call bar, request bars), including the gap under it. */
export const BAR_STEP = 58;

/** The tab-root paths. Anything floating over them has to clear TAB_BAR_SPACE as well. */
export const TAB_PATHS: readonly string[] = ['/', '/carousel', '/clubs', '/chats', '/profile'];

/**
 * Bottom padding a tab screen needs so its last row clears the floating bar: the safe-area inset
 * plus the bar. Add the screen's own breathing room on top of it.
 */
export function useTabBarSpace(): number {
  return useSafeAreaInsets().bottom + TAB_BAR_SPACE;
}
