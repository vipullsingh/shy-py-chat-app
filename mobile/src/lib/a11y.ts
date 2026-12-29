// The two system switches that our glass and motion have to obey. Not every platform has both
// (the web and Android have no "reduce transparency", and react-native-web does not always expose
// the matching event), so every call is guarded and the answer defaults to "off": a platform that
// cannot tell us keeps the full look.
import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

type Flag = 'isReduceMotionEnabled' | 'isReduceTransparencyEnabled';
type Event = 'reduceMotionChanged' | 'reduceTransparencyChanged';

function useFlag(flag: Flag, event: Event): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    const read = AccessibilityInfo[flag];
    if (typeof read !== 'function') return;
    Promise.resolve(read.call(AccessibilityInfo))
      .then((v) => {
        if (alive) setOn(!!v);
      })
      .catch(() => {});
    let sub: { remove: () => void } | undefined;
    try {
      sub = AccessibilityInfo.addEventListener(event, (v) => setOn(!!v));
    } catch {
      // The platform does not report changes to this one: the first read stands.
    }
    return () => {
      alive = false;
      sub?.remove();
    };
  }, [flag, event]);
  return on;
}

/** True when the user asked for less animation: move things plainly, or not at all. */
export function useReduceMotion(): boolean {
  return useFlag('isReduceMotionEnabled', 'reduceMotionChanged');
}

/** True when the user asked for less transparency: replace blur and glass with a solid fill. */
export function useReduceTransparency(): boolean {
  return useFlag('isReduceTransparencyEnabled', 'reduceTransparencyChanged');
}
