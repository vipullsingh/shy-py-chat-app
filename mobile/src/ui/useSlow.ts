import { useEffect, useState } from 'react';

/**
 * true once `loading` has lasted longer than `ms` (default 10 s): time to swap the
 * skeletons for a retry state (PRD section 2). The one copy; every screen uses this.
 */
export function useSlow(loading: boolean, ms = 10_000): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setSlow(true), ms);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [loading, ms]);
  return loading && slow;
}
