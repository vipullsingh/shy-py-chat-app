// Decides where the user belongs: sign-in, an onboarding step, the restriction screen or the app.
import { router, useSegments } from 'expo-router';
import { useEffect } from 'react';

import type { OnboardingStep } from '@/api/types';
import { useAuth } from '@/state/auth';

/** Route for each unfinished onboarding step (progress is saved on the server after every step). */
export const ONBOARDING_ROUTE: Record<Exclude<OnboardingStep, 'done'>, string> = {
  age: '/(onboarding)/age',
  rules: '/(onboarding)/rules',
  profile: '/(onboarding)/profile',
  interests: '/(onboarding)/interests',
  permissions: '/(onboarding)/permissions',
};
const SIGN_IN_SCREENS = ['welcome', 'code'];
// A banned user can still delete the account, download data, manage a subscription and contact support.
const ALLOWED_WHEN_BANNED = ['restricted', 'settings', 'plus'];

/** Where to go for the current session, or null to stay put. `segments` is the current route. */
export function resolveRedirect(segments: string[]): string | null {
  const { status, bootstrap } = useAuth.getState();
  const group = segments[0];
  const atRoot = segments.length === 0 || (segments.length === 1 && group === 'index');
  const inOnboarding = group === '(onboarding)';

  if (status === 'loading' || status === 'offline') return null; // the splash screen handles these
  if (status === 'signedOut') return inOnboarding && SIGN_IN_SCREENS.includes(segments[1] ?? '') ? null : '/(onboarding)/welcome';

  if (bootstrap?.restriction?.level === 'ban') return ALLOWED_WHEN_BANNED.includes(group ?? '') ? null : '/restricted';

  const step = bootstrap?.onboardingStep ?? 'done';
  if (step !== 'done') {
    // Stay on any onboarding step the user is working through, but leave the sign-in screens.
    if (inOnboarding && !SIGN_IN_SCREENS.includes(segments[1] ?? '')) return null;
    return ONBOARDING_ROUTE[step];
  }
  return inOnboarding || atRoot ? '/(tabs)' : null;
}

/** Runs the gate whenever the session or the route changes. Call once in the root layout. */
export function useAuthGate(): void {
  const segments = useSegments() as string[];
  const status = useAuth((s) => s.status);
  const step = useAuth((s) => s.bootstrap?.onboardingStep);
  const banned = useAuth((s) => s.bootstrap?.restriction?.level === 'ban');
  const key = segments.join('/');
  useEffect(() => {
    const target = resolveRedirect(segments);
    if (target) router.replace(target as never);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, step, banned, key]);
}
