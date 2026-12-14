import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Animated, Easing, Keyboard, useWindowDimensions } from 'react-native';
import { useReducedMotion } from './useReducedMotion';

// Match PageEntrance on surfaces outside the native ios_from_right stack.
const easing = Easing.bezier(0.32, 0.72, 0, 1);

export function useBackSlide(back: () => void, busy = false, enabled = true) {
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const drag = useRef(new Animated.Value(0)).current;
  const [leaving, setLeaving] = useState(false);
  const locked = useRef(false);
  const latest = useRef({ back, width, busy, enabled, reduced });
  latest.current = { back, width, busy, enabled, reduced };

  useLayoutEffect(() => () => {
    locked.current = false;
    drag.stopAnimation();
  }, [drag]);

  // A nested form or sheet can stay mounted and replace its contents on return.
  useLayoutEffect(() => {
    if (!leaving) {
      locked.current = false;
      drag.setValue(0);
    }
  }, [drag, leaving]);

  const slideBack = useCallback((fromGesture = false) => {
    const current = latest.current;
    if (locked.current || current.busy) return;
    if (!current.enabled || current.reduced) { current.back(); return; }
    locked.current = true;
    setLeaving(true);
    Keyboard.dismiss();
    Animated.timing(drag, {
      toValue: current.width, duration: fromGesture ? 180 : 290, easing, useNativeDriver: true,
    }).start(({ finished }) => {
      if (!locked.current) return;
      setLeaving(false);
      if (finished && !latest.current.busy && latest.current.enabled) latest.current.back();
    });
  }, [drag]);

  return { drag, leaving, slideBack, width, reduced };
}
