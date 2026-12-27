// Turns a shared link (https://shypy.in/t/<id>, /u/<id>) into the app route it stands for.
// Every other link is left as it is. The auth gate still decides whether the person may go there.
import { routeForSharedPath } from '@/lib/share';

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    // `path` may be a full URL or only a path.
    const url = new URL(path, 'shypy://app');
    return routeForSharedPath(url.pathname) ?? path;
  } catch {
    return path;
  }
}
