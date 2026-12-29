// Small helpers shared by the call screens and overlays.
import * as Haptics from 'expo-haptics';
import { usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { TalkRequest as ApiTalkRequest, UserBrief } from '@/api/models';
import { BAR_STEP, TAB_PATHS, useTabBarSpace } from '@/lib/layout';
import { useAuth } from '@/state/auth';
import { useCall, type CallPeer } from '@/state/call';
import { useRequests, type TalkRequest } from '@/state/requests';

import { useCallUI } from './store';

export const myId = (): string | null => useAuth.getState().bootstrap?.me?.id ?? null;
export const limit = (key: string, fallback: number): number => useAuth.getState().bootstrap?.config?.limits?.[key] ?? fallback;

/** A person's picture, or null to fall back to the coloured initial. */
export const avatarUri = (u: UserBrief | null | undefined): string | null => (u && u.avatar && u.avatar.status !== 'rejected' ? u.avatar.url : null);

export const toPeer = (u: UserBrief): CallPeer => ({ id: u.id, nickname: u.nickname, avatarUrl: avatarUri(u), rating: u.rating });

/** API talk request → the shape the requests store keeps ("person" is always the other side). */
export function toStoreRequest(r: ApiTalkRequest, box: 'incoming' | 'outgoing'): TalkRequest {
  const u = box === 'incoming' ? r.from : r.to;
  return {
    id: r.id,
    person: { id: u.id, nickname: u.nickname, avatarUrl: avatarUri(u), rating: u.rating, state: u.state, languages: box === 'incoming' ? r.fromLanguages : undefined, isFave: box === 'incoming' ? r.fromIsFave : undefined },
    topicId: r.topic?.id ?? null,
    topicText: r.topic?.text ?? null,
    note: r.note || null,
    status: r.status,
    expiresAt: r.expiresAt,
    createdAt: r.createdAt,
  };
}

const two = (n: number) => String(n).padStart(2, '0');
/** 272 → "04:32", 3723 → "1:02:03". */
export function clock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  return h > 0 ? `${h}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
}
/** 102 → "1:42" (request countdowns). */
export function countdown(totalSec: number): string {
  const s = Math.max(0, Math.ceil(totalSec));
  return `${Math.floor(s / 60)}:${two(s % 60)}`;
}
export const secondsLeft = (iso: string, now: number): number => Math.max(0, (Date.parse(iso) - now) / 1000);

/** Re-render on a timer. Returns Date.now(). */
export function useNow(intervalMs = 1000, active = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs, active]);
  return now;
}

export function haptic(kind: 'light' | 'success' | 'warning' = 'light'): void {
  if (Platform.OS === 'web') return;
  try {
    if (kind === 'light') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    else void Haptics.notificationAsync(kind === 'success' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning).catch(() => {});
  } catch {
    // Haptics are a nicety.
  }
}

/** Where the global call overlays may show, and how far from the bottom edge they sit. */
export function useOverlayPlace(): { visible: boolean; bottom: number; onCallScreen: boolean } {
  const pathname = usePathname() || '/';
  const insets = useSafeAreaInsets();
  const tabSpace = useTabBarSpace();
  const ready = useAuth((s) => s.status === 'signedIn' && (s.bootstrap?.onboardingStep ?? 'done') === 'done' && s.bootstrap?.restriction?.level !== 'ban');
  const onCallScreen = /^\/call\/(?!history)/.test(pathname);
  const blocked = onCallScreen || pathname.startsWith('/room/') || pathname === '/restricted';
  const onTabs = TAB_PATHS.includes(pathname);
  // On a tab root the bars stack above the floating tab bar; elsewhere above the safe area.
  return { visible: ready && !blocked, bottom: (onTabs ? tabSpace : insets.bottom) + 8, onCallScreen };
}

/** Height of one overlay bar, including the gap under it. Bars stack on top of each other. */
export { BAR_STEP };

/**
 * How many call bars are stacked above the bottom edge right now: the mini call bar, one per
 * waiting outgoing request, and the incoming tray (which hides itself during a call).
 * Anything else that floats over the bottom, such as toasts, stacks on top of these.
 */
export function useOverlayBarCount(): number {
  const inCall = useCall((s) => !!s.current);
  const joining = useCallUI((s) => s.phase !== 'idle');
  const outgoing = useRequests((s) => s.outgoing.filter((r) => r.status === 'waiting').length);
  const incoming = useRequests((s) => s.incoming.filter((r) => r.status === 'waiting').length);
  const tray = incoming > 0 && !inCall && !joining ? 1 : 0;
  return (inCall ? 1 : 0) + outgoing + tray;
}

/** Where a toast's bottom edge belongs: clear of the tab bar and of every call bar on screen. */
export function useToastBottom(): number {
  const place = useOverlayPlace();
  return place.bottom + useOverlayBarCount() * BAR_STEP;
}

/** The signed-in user's own picture. `me` is typed loosely in the session store, so read both shapes. */
export function myAvatar(me: unknown): string | null {
  const m = me as { avatarUrl?: string | null; avatar?: { url?: string | null } | null } | null;
  return m?.avatar?.url ?? m?.avatarUrl ?? null;
}
