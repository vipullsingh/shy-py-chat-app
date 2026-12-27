// One place that turns server errors into what the user sees (PRD: limit_reached, plus_required,
// restricted and content_rejected behave the same on every screen).
import { router } from 'expo-router';

import { ApiError } from '@/api/client';
import { serverMessage } from '@/api/serverMessage';
import i18n from '@/i18n';
import { useAuth } from '@/state/auth';
import { useUI } from '@/state/ui';

const t = (key: string, opts: Record<string, unknown> = {}): string => String(i18n.t(key, opts));

export const errorCode = (e: unknown): string | null => (e instanceof ApiError ? e.code : null);

/** Text for an error, without showing it. */
export function describeError(e: unknown, fallbackKey = 'common:error.generic'): string {
  if (!(e instanceof ApiError)) return t(fallbackKey);
  if (e.isNetwork) return t('common:error.network');
  switch (e.code) {
    case 'rate_limited':
      return t('common:error.rateLimited');
    case 'limit_reached':
      return t('chats:error.limit');
    case 'plus_required':
      return t('chats:error.plus');
    case 'restricted':
      return t('chats:error.restricted');
    case 'content_rejected': {
      const reason = typeof e.details.reason === 'string' ? e.details.reason : '';
      return reason ? t('chats:error.rejectedWhy', { reason }) : t('chats:error.rejected');
    }
    case 'blocked':
      return t('chats:error.blocked');
    case 'forbidden':
      return t('chats:error.forbidden');
    default:
      return serverMessage(e, fallbackKey);
  }
}

/**
 * Show an error as a toast. Limits and Plus-only features add a "See Plus" action for free users.
 * Pass `plus: false` on call and safety flows, where Plus is never offered.
 */
export function showError(e: unknown, opts: { fallbackKey?: string; plus?: boolean; message?: string } = {}): void {
  const message = opts.message ?? describeError(e, opts.fallbackKey);
  const isPlus = useAuth.getState().bootstrap?.me?.plan === 'plus';
  const offer = opts.plus !== false && !isPlus && e instanceof ApiError && (e.code === 'plus_required' || (e.code === 'limit_reached' && e.details.plusRemoves !== false));
  useUI.getState().toast(message, 'error', offer ? { label: t('chats:error.seePlus'), onPress: () => router.push('/plus') } : undefined);
}
