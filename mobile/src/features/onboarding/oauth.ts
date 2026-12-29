// Google / Apple sign-in for O2.
//
// A build with the providers' SDKs configured (oauthNative.native.ts) gets a real ID token from
// Google or Apple. Without them, DEVELOPMENT BUILDS ONLY send the fake token "dev:<random id>",
// which the API accepts only when it runs with ENV=dev. A release build never sends it: it
// reports that the method is not available. The Welcome screen shows a method only when the
// server says it is configured (GET /meta signIn).
import { authApi } from '@/api/auth';
import { ApiError } from '@/api/client';
import type { AuthResult } from '@/api/types';
import { prefs } from '@/lib/storage';

import { nativeIdToken, nativeOAuthAvailable } from './oauthNative';

export type OAuthProvider = 'google' | 'apple';

/** Thrown when the person closes the provider's sign-in window. O2 returns without an error. */
export class OAuthCancelled extends Error {}

const DEV_ID_KEY = 'shypy.dev.oauth.';

/** DEV ONLY. A stable fake identity per provider, so signing in twice reaches the same account. */
async function devIdToken(provider: OAuthProvider): Promise<string> {
  let id = await prefs.get(DEV_ID_KEY + provider);
  if (!id) {
    id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    await prefs.set(DEV_ID_KEY + provider, id);
  }
  return `dev:${id}`;
}

async function getIdToken(provider: OAuthProvider): Promise<string> {
  if (nativeOAuthAvailable(provider)) {
    const token = await nativeIdToken(provider);
    if (token === null) throw new OAuthCancelled();
    return token;
  }
  if (__DEV__) return devIdToken(provider);
  throw new ApiError(0, 'oauth_unavailable', 'This sign-in method is not available yet.');
}

/** Sign in with Google or Apple and exchange the ID token for a ShyPy session (POST /auth/oauth). */
export async function signInWithProvider(provider: OAuthProvider): Promise<AuthResult> {
  const idToken = await getIdToken(provider);
  return authApi.oauth(provider, idToken);
}
