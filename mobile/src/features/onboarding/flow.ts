// Moving between onboarding steps. Progress is saved on the server after every step.
import { router } from 'expo-router';

import { ApiError } from '@/api/client';
import type { OnboardingStep } from '@/api/types';
import { ONBOARDING_ROUTE } from '@/lib/gate';
import { useAuth } from '@/state/auth';

/** Number shown in the progress bar for each step (O4 = 1 ... O8 = 5). */
export const STEP_NUMBER: Record<Exclude<OnboardingStep, 'done'>, number> = { age: 1, rules: 2, profile: 3, interests: 4, permissions: 5 };

/** Call after a step's POST succeeds with the `onboardingStep` the server answered. */
export async function advance(step: OnboardingStep): Promise<void> {
  if (step === 'done') {
    // Load `me` and the config before the tabs open. The auth gate then leaves onboarding by itself.
    await useAuth.getState().refreshBootstrap();
    useAuth.getState().setOnboardingStep('done');
    router.replace('/(tabs)');
    return;
  }
  useAuth.getState().setOnboardingStep(step);
  router.replace(ONBOARDING_ROUTE[step] as never);
}

/**
 * The server answers `wrong_step` when the app is behind (the step was finished on another device).
 * Jumps to the step the server names. Returns true when it handled the error.
 */
export function recoverStep(e: unknown): boolean {
  if (!(e instanceof ApiError) || e.code !== 'wrong_step') return false;
  const step = e.details.onboardingStep;
  if (step !== 'done' && !(typeof step === 'string' && step in STEP_NUMBER)) return false;
  void advance(step as OnboardingStep);
  return true;
}

/** Field errors from a 422 `validation` answer: { nickname: "reason" }. */
export function fieldErrors(e: unknown): Record<string, string> {
  if (!(e instanceof ApiError) || e.code !== 'validation') return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(e.details)) if (typeof v === 'string') out[k] = v;
  return out;
}
