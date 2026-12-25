// One pattern for every settings object (privacy, notifications, app): read with react-query,
// change optimistically, roll back and explain when the server says no.
import { useQuery, type QueryKey } from '@tanstack/react-query';

import { queryClient } from '@/state/query';

import { showError } from './shared';

export function useSettings<T extends object>(key: QueryKey, load: () => Promise<T>, save: (patch: Partial<T>) => Promise<T | void>, opts: { plusReason?: string } = {}) {
  const query = useQuery({ queryKey: key, queryFn: load });
  /** `quiet`: the change already applied on this device (language, theme), so a failed sync is not an error to show. */
  const update = (patch: Partial<T>, quiet = false) => {
    const before = queryClient.getQueryData<T>(key);
    if (before) queryClient.setQueryData<T>(key, { ...before, ...patch });
    else if (!quiet) return;
    save(patch).then(
      (next) => {
        if (next && typeof next === 'object') queryClient.setQueryData<T>(key, next);
      },
      (e: unknown) => {
        if (quiet) return;
        queryClient.setQueryData<T>(key, before);
        showError(e, opts);
      },
    );
  };
  return { query, data: query.data, update };
}

/** Published support address (PRD P6: Contact us must always reach one). TODO(release): confirm the mailbox. */
export const SUPPORT_EMAIL = 'support@shypy.in';
