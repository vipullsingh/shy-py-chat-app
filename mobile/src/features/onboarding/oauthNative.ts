// Web / default: there is no Google or Apple SDK here. The native version is oauthNative.native.ts.
// Keep both files' exports identical.
import type { OAuthProvider } from './oauth';

/** true when this build can sign in with the provider's own SDK. */
export function nativeOAuthAvailable(_provider: OAuthProvider): boolean {
  return false;
}

/** The provider's ID token, or null when the person closed the sign-in window. */
export async function nativeIdToken(_provider: OAuthProvider): Promise<string | null> {
  throw new Error('oauth_unavailable');
}
