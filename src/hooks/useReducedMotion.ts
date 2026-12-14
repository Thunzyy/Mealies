import { useEffect, useState } from 'react';
import { useReducedMotion as useInitialMotionPreference } from 'react-native-reanimated';
import { AccessibilityInfo } from 'react-native';

let lastKnown: boolean | undefined;

export function useReducedMotion() {
  // A page must know the preference on its very first frame. Keep listening
  // for changes while the app stays open, including between page mounts.
  const initial = useInitialMotionPreference();
  const [reduced, setReduced] = useState(lastKnown ?? initial);
  useEffect(() => {
    let active = true;
    const update = (value: boolean) => {
      lastKnown = value;
      setReduced(value);
    };
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', update);
    AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (active) update(value);
    }).catch(() => { /* Keep the synchronous preference. */ });
    return () => { active = false; subscription.remove(); };
  }, []);
  return reduced;
}
