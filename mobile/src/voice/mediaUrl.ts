import { API_URL } from '@/api/client';

/**
 * A development API hands out ws://localhost:7880, which only means the right machine on that
 * machine. On a phone or an emulator the media server is where the API is, so its host is used.
 */
export function reachableMediaUrl(url: string): string {
  const apiHost = /^https?:\/\/([^/:]+)/.exec(API_URL)?.[1];
  return apiHost ? url.replace(/^(wss?:\/\/)(localhost|127\.0\.0\.1)(?=[:/]|$)/, `$1${apiHost}`) : url;
}
