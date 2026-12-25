// Tab bar badges (PRD section 2): Home dot for new topics, Clubs dot when a joined club is live,
// Chats count of unread chats and requests, Profile dot for new visitors or gifts.
// Feature code sets them: useBadges.getState().set('chats', 3)
import { create } from 'zustand';

export type TabKey = 'home' | 'carousel' | 'clubs' | 'chats' | 'profile';
export type TabBadge = 'dot' | number | null | undefined;

type BadgeState = {
  badges: Partial<Record<TabKey, TabBadge>>;
  set: (tab: TabKey, badge: TabBadge) => void;
  clear: () => void;
};

export const useBadges = create<BadgeState>((set) => ({
  badges: {},
  set: (tab, badge) => set((s) => ({ badges: { ...s.badges, [tab]: badge } })),
  clear: () => set({ badges: {} }),
}));

export const useTabBadges = () => useBadges((s) => s.badges);
