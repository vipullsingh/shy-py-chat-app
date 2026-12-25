// Session state. Tokens live in the keychain / keystore (AsyncStorage on web).
import { create } from 'zustand';

import { ApiError, configureAuth, sessionLoaded } from '@/api/client';
import { authApi } from '@/api/auth';
import type { AuthTokens, Bootstrap, Me, OnboardingStep } from '@/api/types';
import { secure } from '@/lib/storage';

const KEY = 'shypy.session';

export type AuthStatus =
  | 'loading' // reading storage / first bootstrap
  | 'signedOut'
  | 'signedIn'
  | 'offline'; // has tokens but the server did not answer: show retry

type AuthState = {
  status: AuthStatus;
  accessToken: string | null;
  refreshToken: string | null;
  bootstrap: Bootstrap | null;

  /** Read saved tokens and load /bootstrap. Called once at app start and by "Try again". */
  hydrate: () => Promise<void>;
  /** After OTP / OAuth success: save tokens and load /bootstrap. */
  signIn: (tokens: AuthTokens) => Promise<void>;
  /** Clear the session locally. Pass `remote: true` to also call /auth/logout. */
  signOut: (opts?: { remote?: boolean }) => Promise<void>;
  /** Reload /bootstrap (after onboarding steps, purchases, restrictions). */
  refreshBootstrap: () => Promise<Bootstrap | null>;
  /** Move onboarding forward locally right after a step succeeds. */
  setOnboardingStep: (step: OnboardingStep) => void;
  /** Merge fields into `me` after a profile edit or a coin change. */
  patchMe: (patch: Partial<Me>) => void;
};

export const useAuth = create<AuthState>((set, get) => ({
  status: 'loading',
  accessToken: null,
  refreshToken: null,
  bootstrap: null,

  hydrate: async () => {
    set({ status: 'loading' });
    let tokens: AuthTokens | null = get().accessToken && get().refreshToken ? { accessToken: get().accessToken!, refreshToken: get().refreshToken! } : null;
    if (!tokens) {
      const raw = await secure.get(KEY);
      try {
        tokens = raw ? (JSON.parse(raw) as AuthTokens) : null;
      } catch {
        tokens = null;
      }
    }
    if (!tokens?.accessToken) {
      set({ status: 'signedOut', accessToken: null, refreshToken: null, bootstrap: null });
      sessionLoaded();
      return;
    }
    set({ accessToken: tokens.accessToken, refreshToken: tokens.refreshToken });
    sessionLoaded();
    try {
      const bootstrap = await authApi.bootstrap();
      set({ status: 'signedIn', bootstrap });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return; // the client already signed us out
      set({ status: 'offline' });
    }
  },

  signIn: async (tokens) => {
    set({ accessToken: tokens.accessToken, refreshToken: tokens.refreshToken });
    await secure.set(KEY, JSON.stringify(tokens));
    const bootstrap = await authApi.bootstrap();
    set({ status: 'signedIn', bootstrap });
  },

  signOut: async (opts) => {
    if (opts?.remote && get().accessToken) {
      try {
        await authApi.logout();
      } catch {
        // Signing out locally is enough.
      }
    }
    await secure.remove(KEY);
    set({ status: 'signedOut', accessToken: null, refreshToken: null, bootstrap: null });
  },

  refreshBootstrap: async () => {
    try {
      const bootstrap = await authApi.bootstrap();
      set({ bootstrap, status: 'signedIn' });
      return bootstrap;
    } catch {
      return get().bootstrap;
    }
  },

  setOnboardingStep: (step) => set((s) => (s.bootstrap ? { bootstrap: { ...s.bootstrap, onboardingStep: step } } : {})),
  patchMe: (patch) => set((s) => (s.bootstrap?.me ? { bootstrap: { ...s.bootstrap, me: { ...s.bootstrap.me, ...patch } } } : {})),
}));

configureAuth({
  getTokens: () => {
    const { accessToken, refreshToken } = useAuth.getState();
    return accessToken && refreshToken ? { accessToken, refreshToken } : null;
  },
  setTokens: async (tokens) => {
    useAuth.setState({ accessToken: tokens.accessToken, refreshToken: tokens.refreshToken });
    await secure.set(KEY, JSON.stringify(tokens));
  },
  onSignOut: () => useAuth.getState().signOut(),
});

// Convenience selectors.
export const useMe = () => useAuth((s) => s.bootstrap?.me ?? null);
// A stable fallback: a selector that returns a new object every time makes React re-render forever.
const NO_CONFIG: NonNullable<Bootstrap['config']> = {} as NonNullable<Bootstrap['config']>;
export const useConfig = () => useAuth((s) => s.bootstrap?.config ?? NO_CONFIG);
export const useIsPlus = () => useAuth((s) => ((s.bootstrap?.me?.plan as { tier?: string } | string | undefined) as { tier?: string } | undefined)?.tier === 'plus');
/** Read a remote-config limit with the PRD default as fallback: useLimit('freeTopicsPerDay', 5). */
export const useLimit = (key: string, fallback: number) => useAuth((s) => s.bootstrap?.config?.limits?.[key] ?? fallback);
