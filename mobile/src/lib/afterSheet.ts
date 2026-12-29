import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';

/** A second modal cannot open while the first is still closing on iOS. */
export const SHEET_CLOSE_MS = Platform.OS === 'ios' ? 420 : 60;

/**
 * Returns a `runAfterSheet(fn)` that fires once the sheet just closed has animated out.
 * Pending callbacks are cancelled when the screen unmounts, so a navigation, a toast or a
 * system picker can never fire against a screen that has already gone away.
 */
export function useAfterSheet(delayMs: number = SHEET_CLOSE_MS): (fn: () => void) => void {
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(
    () => () => {
      for (const id of timers.current) clearTimeout(id);
      timers.current = [];
    },
    [],
  );
  return useCallback(
    (fn: () => void) => {
      timers.current.push(setTimeout(fn, delayMs));
    },
    [delayMs],
  );
}
