// Google / Apple sign-in for O2.
//
// TODO(release): replace `devIdToken` with the real SDKs before shipping:
//   - Google: @react-native-google-signin/google-signin (or expo-auth-session) -> the Google ID token
//   - Apple:  expo-apple-authentication -> credential.identityToken
// Until then DEVELOPMENT BUILDS ONLY send the fake token "dev:<random id>", which the API accepts
// only when it runs with ENV=dev. Release builds refuse to sign in this way.
import { authApi } from '@/api/auth';
import { ApiError } from '@/api/client';
import type { AuthResult } from '@/api/types';
import { prefs } from '@/lib/storage';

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
  if (__DEV__) return devIdToken(provider);
  // TODO(release): call the real provider SDK here and throw OAuthCancelled when the user backs out.
  throw new ApiError(0, 'oauth_unavailable', 'This sign-in method is not available yet.');
}

/** Sign in with Google or Apple and exchange the ID token for a ShyPy session (POST /auth/oauth). */
export async function signInWithProvider(provider: OAuthProvider): Promise<AuthResult> {
  const idToken = await getIdToken(provider);
  return authApi.oauth(provider, idToken);
}
