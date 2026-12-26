// Small helpers shared by the home screens.
import { router } from 'expo-router';
import { Platform, Share, type TextStyle } from 'react-native';
import * as Linking from 'expo-linking';

import { API_URL, ApiError } from '@/api/client';
import type { Topic, UserBrief } from '@/api/models';
import i18n from '@/i18n';
import { useAuth } from '@/state/auth';
import { useUI, type TalkTarget } from '@/state/ui';

/** Removes the browser's focus ring from a bare TextInput on web (the box around it shows focus instead). */
export const noOutline = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : undefined;

/** Absolute URL for a media path the API may return relative ("/v1/media/..."). */
export const mediaUrl = (url: string | null | undefined): string | null => (!url ? null : /^https?:|^data:|^file:|^blob:/.test(url) ? url : `${API_URL}${url.startsWith('/') ? '' : '/'}${url}`);

/** Photo URL of a user, or null when the avatar is an illustration or still hidden. */
export const avatarPhoto = (user: Pick<UserBrief, 'avatar'> | null | undefined): string | null => (user?.avatar?.url && user.avatar.status !== 'rejected' ? mediaUrl(user.avatar.url) : null);

/** "now", "5m", "3h", "2d" */
export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  const then = iso ? new Date(iso).getTime() : NaN;
  if (!Number.isFinite(then)) return '';
  const min = Math.floor(Math.max(0, now - then) / 60_000);
  if (min < 1) return i18n.t('home:time.now');
  if (min < 60) return i18n.t('home:time.minutes', { n: min });
  const hours = Math.floor(min / 60);
  if (hours < 24) return i18n.t('home:time.hours', { n: hours });
  return i18n.t('home:time.days', { n: Math.floor(hours / 24) });
}

/** "9:30 pm" in the app language. */
export function clockTime(iso: string | number | null | undefined): string {
  if (iso === null || iso === undefined) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(i18n.language === 'hi' ? 'hi-IN' : 'en-IN', { hour: 'numeric', minute: '2-digit' });
}

/** Plus membership. Accepts both shapes of `me.plan` ("plus" or { tier: "plus" }). */
export const useIsPlusMember = () =>
  useAuth((s) => {
    const plan: unknown = s.bootstrap?.me?.plan;
    return plan === 'plus' || (typeof plan === 'object' && plan !== null && (plan as { tier?: string }).tier === 'plus');
  });

export const useCoins = () => useAuth((s) => (typeof s.bootstrap?.me?.coins === 'number' ? s.bootstrap.me.coins : 0));
export const useMyId = () => useAuth((s) => s.bootstrap?.me?.id ?? null);

/** Opens the talk request sheet (C1, owned by the calls area). */
export function openTalk(user: UserBrief, topic: (Pick<Topic, 'id' | 'text'> & { wakeAt?: string | null }) | null, source: NonNullable<TalkTarget['source']>) {
  // A "Wake me up" topic whose time has come: the first person to answer calls the author at once (H3).
  if (topic?.wakeAt && new Date(topic.wakeAt).getTime() <= Date.now()) source = 'wake';
  useUI.getState().openTalkRequest({ userId: user.id, nickname: user.nickname, avatarUrl: avatarPhoto(user), rating: user.rating, topicId: topic?.id, topicText: topic?.text, source });
}

export function shareTopic(topic: Pick<Topic, 'id' | 'text'>) {
  const url = Linking.createURL(`/topic/${topic.id}`);
  void Share.share({ message: `${topic.text}\n${url}` }).catch(() => {});
}

/**
 * Shows the right message for a failed action. Limits, Plus-only features, restrictions and
 * rejected text each get their own copy; everything else falls back to a generic line.
 */
export function showActionError(e: unknown, fallback?: string): void {
  const ui = useUI.getState();
  const t = i18n.t.bind(i18n);
  if (!(e instanceof ApiError)) return ui.toast(fallback ?? t('common:error.generic'), 'error');
  if (e.isNetwork) return ui.toast(t('common:error.network'), 'error');
  switch (e.code) {
    case 'limit_reached': {
      const time = clockTime(typeof e.details.resetsAt === 'string' ? e.details.resetsAt : null);
      const message = time ? t('home:errors.limitReachedAt', { time }) : t('home:errors.limitReached');
      return e.details.plusRemoves ? ui.toast(message, 'info', { label: t('home:errors.seePlus'), onPress: () => router.push('/plus') }) : ui.toast(message, 'info');
    }
    case 'plus_required':
      router.push('/plus');
      return;
    case 'restricted':
      return ui.toast(t('home:errors.restricted'), 'error', { label: t('home:errors.seeWhy'), onPress: () => router.push('/restricted') });
    case 'content_rejected':
      return ui.toast(t('home:errors.contentRejected'), 'error');
    case 'blocked':
    case 'not_found':
      return ui.toast(t('home:errors.unavailable'), 'info');
    case 'rate_limited':
      return ui.toast(t('common:error.rateLimited'), 'info');
    default:
      return ui.toast(fallback ?? t('common:error.generic'), 'error');
  }
}
