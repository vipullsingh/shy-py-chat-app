import { useEffect, useState } from 'react';

/** true once `loading` has lasted longer than `ms` (default 10 s): time to offer a retry. */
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
