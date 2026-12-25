// Small helpers shared by the chat and club screens.
import { useCallback, useEffect, useRef, useState } from 'react';

import type { UserBrief } from '@/api/models';
import i18n from '@/i18n';
import { useAuth } from '@/state/auth';

export const avatarUri = (u: UserBrief | null | undefined): string | null => (u && u.avatar && u.avatar.status !== 'rejected' ? u.avatar.url : null);
export const useMyId = (): string | null => useAuth((s) => s.bootstrap?.me?.id ?? null);

const locale = () => (i18n.language === 'hi' ? 'hi-IN' : 'en-IN');
const DAY = 86_400_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const fmt = (d: Date, opts: Intl.DateTimeFormatOptions): string => {
  try {
    return new Intl.DateTimeFormat(locale(), opts).format(d);
  } catch {
    return d.toDateString();
  }
};

/** "9:38 pm" */
export function clockTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return fmt(d, { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
}

/** How many calendar days ago (0 = today). */
export function daysAgo(iso: string, now = Date.now()): number {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 0;
  return Math.round((startOfDay(new Date(now)) - startOfDay(d)) / DAY);
}

/** Day separator and list time: "Today", "Yesterday", "Tue", "14 Dec". */
export function dayLabel(iso: string, short = false): string {
  const n = daysAgo(iso);
  if (n <= 0) return short ? clockTime(iso) : i18n.t('chats:day.today');
  if (n === 1) return i18n.t('chats:day.yesterday');
  const d = new Date(iso);
  if (n < 7) return fmt(d, { weekday: short ? 'short' : 'long' });
  return fmt(d, d.getFullYear() === new Date().getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Compact age for activity rows and reports: "now", "12 min", "3h", "Tue", "14 Dec". */
export function shortAgo(iso: string, now = Date.now()): string {
  const ms = now - Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  if (ms < 60_000) return i18n.t('chats:ago.now');
  if (ms < 3_600_000) return i18n.t('chats:ago.min', { count: Math.floor(ms / 60_000) });
  if (ms < DAY && daysAgo(iso, now) === 0) return i18n.t('chats:ago.hour', { count: Math.floor(ms / 3_600_000) });
  return dayLabel(iso, true);
}

/** "Nov 2026" */
export const monthYear = (iso: string): string => fmt(new Date(iso), { month: 'short', year: 'numeric' });

/** 42 → "0:42" */
export function mmss(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** 2431 → "2,431", 5400 → "5.4k" */
export function compact(n: number): string {
  if (n >= 100_000) return `${Math.round(n / 1000)}k`;
  if (n >= 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return n.toLocaleString('en-IN');
}

/** Re-render every `intervalMs` while `active`. Returns Date.now(). */
export function useNow(intervalMs = 1000, active = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs, active]);
  return now;
}

/** A value that follows `value` after `ms` of quiet (search boxes). */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** true once `loading` has lasted 10 seconds: screens then offer a retry instead of more skeletons. */
export function useSlow(loading: boolean, ms = 10_000): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!loading) return;
    const id = setTimeout(() => setSlow(true), ms);
    return () => {
      clearTimeout(id);
      setSlow(false);
    };
  }, [loading, ms]);
  return loading && slow;
}

/** Seconds left on a countdown, and a function that starts it (slow mode). */
export function useCooldown(): [number, (seconds: number) => void] {
  const [left, setLeft] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const start = useCallback((seconds: number) => {
    const until = Date.now() + seconds * 1000;
    if (timer.current) clearInterval(timer.current);
    setLeft(Math.ceil(seconds));
    timer.current = setInterval(() => {
      const next = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setLeft(next);
      if (next === 0 && timer.current) {
        clearInterval(timer.current);
        timer.current = null;
      }
    }, 250);
  }, []);
  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
    },
    [],
  );
  return [left, start];
}

let seq = 0;
/** Client id for optimistic sends. */
export const newClientId = (): string => `c-${Date.now().toString(36)}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
