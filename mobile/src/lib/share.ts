// Links people share (H1, H4, P1, P2): https://shypy.in/t/<topic id> and /u/<user id>.
// On a phone with ShyPy the system opens the app and src/app/+native-intent.tsx turns the link into
// a route; anywhere else the link shows a page that offers the app. The host comes from GET /meta.
import type { Meta } from '@/api/meta';
import { queryClient } from '@/state/query';

const DEFAULT_BASE = 'https://shypy.in';

export function shareUrl(kind: 't' | 'u', id: string): string {
  const base = queryClient.getQueryData<Meta>(['meta'])?.shareBaseUrl || DEFAULT_BASE;
  return `${base.replace(/\/+$/, '')}/${kind}/${encodeURIComponent(id)}`;
}

/** The app route for a shared link's path, or null when the path is not a shared link. */
export function routeForSharedPath(pathname: string): string | null {
  const m = /^\/(t|u)\/([0-9a-fA-F-]{36})\/?$/.exec(pathname);
  if (!m) return null;
  return `${m[1] === 't' ? '/topic/' : '/user/'}${m[2]}`;
}
