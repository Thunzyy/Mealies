import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Gesture } from 'react-native-gesture-handler';
import { useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { cookSwipe, cookTurn, type CookView } from '../lib/cookSwipe';
import { useReducedMotion } from './useReducedMotion';

const KEY = 'cook-reader-view';

function usePage(position: SharedValue<number>, index: number, vertical: boolean, stride: number) {
  return useAnimatedStyle(() => {
    const delta = index - position.value;
    const distance = Math.min(1, Math.abs(delta));
    const offset = delta * stride;
    return vertical
      ? { opacity: 1 - distance * 0.72, transform: [{ translateY: offset }, { scale: 1 - distance * 0.14 }] }
      : { opacity: 1, transform: [{ translateX: offset }] };
  });
}

export function useCookReader(index: number, count: number, enabled: boolean, width: number, height: number,
  next: () => void, previous: () => void) {
  const [view, setView] = useState<CookView>('scroll');
  const chosen = useRef(false);
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(KEY).then(value => {
      if (alive && !chosen.current && value === 'classic') setView(value);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, []);
  const vertical = view === 'scroll';
  const toggle = () => {
    const target = vertical ? 'classic' : 'scroll';
    chosen.current = true;
    setView(target);
    void AsyncStorage.setItem(KEY, target).catch(() => undefined);
  };

  const reduced = useReducedMotion();
  const stride = Math.max(1, vertical ? height * 0.36 : width);
  // All three pages follow the same fractional step, including while a finger is down.
  const position = useSharedValue(index);
  const lastIndex = useRef(index);
  const scrollY = useSharedValue(0);
  const startY = useSharedValue(0);
  const contentHeight = useSharedValue(0);
  const duration = reduced ? 0 : 210;
  useLayoutEffect(() => {
    // A jump via the progress track can skip pages that aren't mounted.
    position.value = Math.abs(index - lastIndex.current) > 1 ? index : withTiming(index, { duration });
    lastIndex.current = index;
  }, [index, duration, position]);
  const pan = Gesture.Pan().enabled(enabled && count > 1).maxPointers(1);
  if (vertical) pan.activeOffsetY([-10, 10]).failOffsetX([-32, 32]);
  else pan.activeOffsetX([-10, 10]).failOffsetY([-20, 20]);
  pan.onBegin(() => {
    'worklet';
    startY.value = scrollY.value;
  })
    .onUpdate(({ translationX, translationY }) => {
      'worklet';
      if (reduced) return;
      const travel = cookSwipe(view, translationX, translationY, startY.value, contentHeight.value - height, index, count);
      position.value = index + Math.max(-1, Math.min(1, travel / stride));
    })
    .onFinalize(({ translationX, translationY }, success) => {
      'worklet';
      const travel = cookSwipe(view, translationX, translationY, startY.value, contentHeight.value - height, index, count);
      const turn = success ? cookTurn(travel) : 0;
      position.value = withTiming(index + turn, { duration });
      if (turn === 1) scheduleOnRN(next);
      if (turn === -1) scheduleOnRN(previous);
    });
  const before = usePage(position, index - 1, vertical, stride);
  const current = usePage(position, index, vertical, stride);
  const after = usePage(position, index + 1, vertical, stride);
  return { vertical, toggle, pan, before, current, after, scrollY, contentHeight };
}
