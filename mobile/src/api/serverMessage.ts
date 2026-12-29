// The server's error messages are written in English. The app does not show them to someone using
// another language: it has its own text for each error code (common:serverError.<code>), and falls
// back to a general message in the app language when a code is new to it.
import i18n from '@/i18n';

/** The text to show for a server error, or null when the app has none for this code in its language. */
export function localServerMessage(e: { code: string; message: string }): string | null {
  // In English the server's own sentence is usually more exact (it can name the field or the limit).
  if ((i18n.language || 'en').startsWith('en') && e.message) return e.message;
  const key = `common:serverError.${e.code}`;
  return i18n.exists(key) ? String(i18n.t(key)) : null;
}

export function serverMessage(e: { code: string; message: string }, fallbackKey = 'common:error.generic'): string {
  return localServerMessage(e) ?? String(i18n.t(fallbackKey));
}
