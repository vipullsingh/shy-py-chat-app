// Helpers shared by the Profile, Money and Safety areas: query keys, the Plus gate, error handling,
// formatting, and a few small building blocks composed from '@/ui'.
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { ApiError } from '@/api/client';
import { metaApi, type Meta } from '@/api/meta';
import type { Lang, Me } from '@/api/models';
import { profileApi } from '@/api/profile';
import i18n, { currentLanguage } from '@/i18n';
import { useOnline } from '@/lib/online';
import { useAuth } from '@/state/auth';
import { useCall } from '@/state/call';
import { queryClient } from '@/state/query';
import { useUI } from '@/state/ui';
import { Button, ErrorRetry, Radio, Sheet, SkeletonList } from '@/ui';

export const qk = {
  me: ['me'] as const,
  meta: ['meta'] as const,
  myTopics: ['me', 'topics'] as const,
  myClubs: ['me', 'clubs'] as const,
  user: (id: string) => ['user', id] as const,
  userTopics: (id: string) => ['user', id, 'topics'] as const,
  userClubs: (id: string) => ['user', id, 'clubs'] as const,
  faves: (tab: 'mine' | 'fans') => ['faves', tab] as const,
  visitors: ['visitors'] as const,
  privacy: ['settings', 'privacy'] as const,
  notifications: ['settings', 'notifications'] as const,
  app: ['settings', 'app'] as const,
  account: ['account'] as const,
  consents: ['consents'] as const,
  blocks: ['blocks'] as const,
  tickets: ['tickets'] as const,
  plus: ['plus'] as const,
  coins: ['coins'] as const,
  coinHistory: ['coins', 'history'] as const,
  gifts: (forUserId?: string) => ['gifts', forUserId ?? 'catalogue'] as const,
  restriction: ['restriction'] as const,
};

// ---------- session helpers ----------

/** My full profile from GET /me. */
export function useMeQuery() {
  return useQuery({ queryKey: qk.me, queryFn: profileApi.me });
}

/** Put a fresh `Me` in the query cache and in the session snapshot other areas read. */
export function setMeCache(me: Me) {
  queryClient.setQueryData(qk.me, me);
  useAuth.getState().patchMe(me as never);
}

// The session snapshot is loosely typed: `plan` is the contract's object, older builds sent a string.
const planIsPlus = (plan: unknown) => plan === 'plus' || (typeof plan === 'object' && plan !== null && (plan as { tier?: string }).tier === 'plus');

/** true for ShyPy Plus members. */
export function usePlus(): boolean {
  return useAuth((s) => planIsPlus(s.bootstrap?.me?.plan));
}

const moneyOn = (features: unknown) => (features as Record<string, boolean> | undefined)?.money === true;
export const moneyEnabled = () => moneyOn(useAuth.getState().bootstrap?.config?.features);
/** Money entry points (Plus, coins, gifts) show only when the release has shipped. */
export function useMoneyEnabled(): boolean {
  return useAuth((s) => moneyOn(s.bootstrap?.config?.features));
}

export function useMeta() {
  return useQuery({ queryKey: qk.meta, queryFn: metaApi.get, staleTime: 60 * 60_000 });
}

/** Navigate with a plain string path (typed routes are off). */
export const go = (path: string) => router.push(path as never);

/**
 * Open the ShyPy Plus offer (S1), highlighting the benefit that matches `reason`.
 * Never during a call or a safety flow, and never before the money release. Returns false when it stayed closed.
 */
export function openPlus(reason?: string): boolean {
  const ui = useUI.getState();
  if (!moneyEnabled() || useCall.getState().current || ui.reportTarget || ui.blockTarget) return false;
  go(reason ? `/plus?reason=${encodeURIComponent(reason)}` : '/plus');
  return true;
}

// ---------- errors ----------

/** Text for any thrown value, in the app language for the codes every screen must handle. */
export function explain(e: unknown): string {
  if (!(e instanceof ApiError)) return i18n.t('common:error.generic');
  if (e.isNetwork) return i18n.t('common:error.network');
  switch (e.code) {
    case 'limit_reached': {
      const at = typeof e.details.resetsAt === 'string' ? e.details.resetsAt : null;
      return at ? i18n.t('profile:errors.limitUntil', { time: fmtDateTime(at) }) : i18n.t('profile:errors.limit');
    }
    case 'plus_required':
      return i18n.t('profile:errors.plusRequired');
    case 'restricted':
      return i18n.t('profile:errors.restricted');
    case 'content_rejected': {
      const reason = typeof e.details.reason === 'string' ? e.details.reason : '';
      return reason ? i18n.t('profile:errors.rejectedReason', { reason }) : i18n.t('profile:errors.rejected');
    }
    case 'rate_limited':
      return i18n.t('common:error.rateLimited');
    case 'unauthorized':
      return i18n.t('common:error.sessionExpired');
    default:
      return e.message || i18n.t('common:error.generic');
  }
}

/** Show an error as a toast, with the right follow-up for limit / Plus / restriction errors. Returns the text. */
export function showError(e: unknown, opts: { plusReason?: string } = {}): string {
  const message = explain(e);
  const ui = useUI.getState();
  if (e instanceof ApiError) {
    const canOffer = moneyEnabled() && !useCall.getState().current && !ui.reportTarget && !ui.blockTarget;
    if (e.code === 'plus_required' && openPlus(opts.plusReason)) return message;
    if (e.code === 'limit_reached' && e.details.plusRemoves === true && canOffer) {
      ui.toast(message, 'error', { label: i18n.t('profile:errors.seePlus'), onPress: () => openPlus(opts.plusReason) });
      return message;
    }
    if (e.code === 'restricted') {
      ui.toast(message, 'error', { label: i18n.t('profile:errors.seeWhy'), onPress: () => go('/restricted') });
      return message;
    }
  }
  ui.toast(message, 'error');
  return message;
}

// ---------- formatting ----------

const locale = () => (currentLanguage() === 'hi' ? 'hi-IN' : 'en-IN');
const safeDate = (iso: string, opts: Intl.DateTimeFormatOptions) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleString(locale(), opts);
  } catch {
    return d.toDateString();
  }
};
export const fmtDate = (iso: string) => safeDate(iso, { day: 'numeric', month: 'short', year: 'numeric' });
export const fmtDateTime = (iso: string) => safeDate(iso, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const fmtNum = (n: number) => n.toLocaleString('en-IN');
export const daysUntil = (iso: string) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));

/** "Just now", "12 min ago", "3 h ago", "2 days ago", then a date. */
export function timeAgo(iso: string): string {
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (Number.isNaN(min)) return '';
  if (min < 1) return i18n.t('profile:time.now');
  if (min < 60) return i18n.t('profile:time.min', { n: min });
  if (min < 60 * 24) return i18n.t('profile:time.hour', { n: Math.floor(min / 60) });
  if (min < 60 * 24 * 30) return i18n.t('profile:time.day', { n: Math.floor(min / (60 * 24)) });
  return fmtDate(iso);
}

/** "Hindi · Fluent" */
export function langLabel(meta: Meta | undefined, lang: Lang): string {
  const found = meta?.languages.find((l) => l.code === lang.code);
  const name = found ? (currentLanguage() === 'hi' ? found.nativeName : found.name) : lang.code.toUpperCase();
  return `${name} · ${i18n.t(`profile:level.${lang.level}`)}`;
}

/** A unique key for money-moving requests. A retry of the same attempt must reuse it. */
export const newIdempotencyKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}-${Math.random().toString(36).slice(2, 8)}`;

// ---------- building blocks ----------

/** true once `active` has stayed true for `ms` (skeletons turn into a retry after 10 seconds). */
export function useSlow(active: boolean, ms = 10_000): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setSlow(true), ms);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [active, ms]);
  return active && slow;
}

/** Loading (skeleton, retry after 10 s), offline and error states for one query. Renders children with the data. */
export function QueryGate<T>({ query, skeleton, children }: { query: UseQueryResult<T>; skeleton?: ReactNode; children: (data: T) => ReactNode }) {
  const { t } = useTranslation();
  const online = useOnline();
  const slow = useSlow(query.isPending);
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (!online) return <ErrorRetry title={t('common:offline')} message={t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void query.refetch()} />;
  if (query.isError || slow) return <ErrorRetry title={t('common:error.loadTitle')} message={query.isError ? explain(query.error) : t('common:error.network')} retryLabel={t('common:retry')} onRetry={() => void query.refetch()} />;
  return <>{skeleton ?? <SkeletonList />}</>;
}

export type Option<T extends string> = { value: T; label: string; sub?: string };

/** Bottom sheet with one radio per option. Closes after a choice. */
export function OptionSheet<T extends string>({ visible, title, options, value, onPick, onClose }: { visible: boolean; title: string; options: readonly Option<T>[]; value: T | null; onPick: (value: T) => void; onClose: () => void }) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      <View style={{ gap: 2, paddingBottom: 8 }}>
        {options.map((o) => (
          <Radio
            key={o.value}
            label={o.sub ? `${o.label}\n${o.sub}` : o.label}
            accessibilityLabel={o.label}
            value={o.value === value}
            onChange={() => {
              onPick(o.value);
              onClose();
            }}
          />
        ))}
      </View>
    </Sheet>
  );
}

/** "Load more" button for cursor lists. */
export function LoadMore({ visible, loading, onPress }: { visible: boolean; loading: boolean; onPress: () => void }) {
  const { t } = useTranslation();
  if (!visible) return null;
  return <Button label={t('profile:loadMore')} kind="outline" height={44} loading={loading} onPress={onPress} style={{ marginTop: 12 }} />;
}
