// Crash reporting. An error nobody caught is sent to the API (POST /crashes), which keeps one
// row per kind of crash for the moderator console. What is sent: the error's name and message,
// its stack, whether it was fatal, the platform and the app version. Nothing about the person:
// no token, no user id, no screen content. See docs/api.md "Crash reports".
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { API_URL } from '@/api/client';

/** At most this many reports per app start: one broken screen must not flood the server. */
const MAX_PER_SESSION = 5;

const sent = new Set<string>();
let installed = false;

function describe(error: unknown): { message: string; stack: string } {
  if (error instanceof Error) return { message: `${error.name}: ${error.message}`, stack: error.stack ?? '' };
  return { message: typeof error === 'string' ? error : 'Unknown error', stack: '' };
}

/** Send one crash. Never throws and never waits: reporting must not make a crash worse. */
export function reportCrash(error: unknown, fatal: boolean): void {
  try {
    const { message, stack } = describe(error);
    const key = message + stack.slice(0, 200);
    if (sent.has(key) || sent.size >= MAX_PER_SESSION) return;
    sent.add(key);
    void fetch(`${API_URL}/v1/crashes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: message.slice(0, 300), stack: stack.slice(0, 6000), fatal, platform: Platform.OS, appVersion: Constants.expoConfig?.version ?? '' }),
    }).catch(() => {});
  } catch {
    // Nothing to do.
  }
}

type GlobalHandler = (error: unknown, isFatal?: boolean) => void;
type ErrorUtilsLike = { getGlobalHandler(): GlobalHandler; setGlobalHandler(handler: GlobalHandler): void };

/** Report uncaught errors. Call once, as early as possible. Development builds are left alone. */
export function installCrashReporter(): void {
  if (installed || __DEV__) return;
  installed = true;
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined') return;
    window.addEventListener('error', (e) => reportCrash(e.error ?? e.message, false));
    window.addEventListener('unhandledrejection', (e) => reportCrash(e.reason, false));
    return;
  }
  const utils = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils;
  if (!utils) return;
  const previous = utils.getGlobalHandler();
  utils.setGlobalHandler((error, isFatal) => {
    reportCrash(error, !!isFatal);
    previous(error, isFatal); // React Native's own handling (the red screen, or closing the app) still runs
  });
}
