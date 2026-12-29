// Google and Apple sign-in through their own SDKs (iOS / Android development and release builds).
// Both modules are loaded lazily and guarded: Expo Go has no Google module, and Apple sign-in
// exists on iOS only.
//
// Google needs EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID (the "Web application" OAuth client: its id is the
// audience of the ID token, so it must also be in the server's GOOGLE_CLIENT_IDS) and, on iOS,
// EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID plus GOOGLE_IOS_URL_SCHEME at build time (app.config.js).
// Apple needs the "Sign in with Apple" capability (app.json ios.usesAppleSignIn); the token's
// audience is the bundle id, which must be in the server's APPLE_CLIENT_IDS.
import { NativeModules, Platform } from 'react-native';

import type { OAuthProvider } from './oauth';

type GoogleModule = typeof import('@react-native-google-signin/google-signin');
type AppleModule = typeof import('expo-apple-authentication');

const WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '';
const IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '';

let google: GoogleModule | null | undefined;

function loadGoogle(): GoogleModule | null {
  if (google !== undefined) return google;
  google = null;
  if (!WEB_CLIENT_ID || (Platform.OS === 'ios' && !IOS_CLIENT_ID)) return google;
  try {
    if (!NativeModules.RNGoogleSignin) return google; // Expo Go, or a build made before the package was added
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@react-native-google-signin/google-signin') as GoogleModule;
    mod.GoogleSignin.configure({ webClientId: WEB_CLIENT_ID, iosClientId: IOS_CLIENT_ID || undefined });
    google = mod;
  } catch {
    google = null;
  }
  return google;
}

function loadApple(): AppleModule | null {
  if (Platform.OS !== 'ios') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-apple-authentication') as AppleModule;
  } catch {
    return null;
  }
}

/** true when this build can sign in with the provider's own SDK. */
export function nativeOAuthAvailable(provider: OAuthProvider): boolean {
  return provider === 'google' ? loadGoogle() !== null : loadApple() !== null;
}

/** The provider's ID token, or null when the person closed the sign-in window. */
export async function nativeIdToken(provider: OAuthProvider): Promise<string | null> {
  if (provider === 'google') {
    const mod = loadGoogle();
    if (!mod) throw new Error('oauth_unavailable');
    try {
      if (Platform.OS === 'android') await mod.GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      const res = await mod.GoogleSignin.signIn();
      if (res.type !== 'success') return null;
      if (!res.data.idToken) throw new Error('oauth_no_token');
      return res.data.idToken;
    } catch (e) {
      if (mod.isErrorWithCode(e) && e.code === mod.statusCodes.SIGN_IN_CANCELLED) return null;
      throw e;
    }
  }
  const apple = loadApple();
  if (!apple || !(await apple.isAvailableAsync())) throw new Error('oauth_unavailable');
  try {
    // No name or email scope: ShyPy asks for a nickname itself and never needs the Apple ID's email.
    const credential = await apple.signInAsync({ requestedScopes: [] });
    if (!credential.identityToken) throw new Error('oauth_no_token');
    return credential.identityToken;
  } catch (e) {
    if ((e as { code?: string } | null)?.code === 'ERR_REQUEST_CANCELED') return null;
    throw e;
  }
}
