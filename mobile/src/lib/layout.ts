import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { bar, control } from '@/theme';

/** Height of the tab bar itself, without the gap under it or the safe-area inset. */
export const TAB_BAR_HEIGHT = control.tabBar;

/** The tab bar floats: the smallest gap it keeps between its bottom edge and the screen edge. */
export const TAB_BAR_GAP = bar.gap;

/** How far the bar may reach into the bottom safe area (the home-indicator strip). */
export const TAB_BAR_OVERLAP = bar.overlap;

/** The tab-root paths. Anything floating over them has to clear the tab bar as well. */
export const TAB_PATHS: readonly string[] = ['/', '/carousel', '/clubs', '/chats', '/profile'];

/** Height of one floating overlay bar (call bar, request bars), including the gap under it. */
export const BAR_STEP = 58;

/**
 * How far the bar's bottom edge sits above the screen edge.
 *
 * It is deliberately not `insets.bottom + gap`: clearing the whole home-indicator strip leaves the
 * bar stranded up the screen. iOS 26's own floating tab bar sits about 20pt off the screen edge on
 * a phone whose bottom inset is 34pt, so it reaches into the indicator strip rather than sitting
 * above it, and that is what makes it read as resting near the edge.
 *
 * Where the inset is larger than the overlap we allow — Android's three-button navigation bar —
 * the inset wins, so the bar never covers the system buttons.
 */
export function useTabBarBottom(): number {
  return Math.max(TAB_BAR_GAP, useSafeAreaInsets().bottom - TAB_BAR_OVERLAP);
}

/**
 * Bottom padding a tab screen needs so its last row clears the floating bar. Nothing in the layout
 * reserves the bar's room (it is absolutely positioned over the content), so every tab screen has
 * to pad its scroll content by this much, and every floating overlay has to clear it. Add the
 * screen's own breathing room on top of it.
 */
export function useTabBarSpace(): number {
  return useTabBarBottom() + TAB_BAR_HEIGHT + TAB_BAR_GAP;
}
