import { createContext, useCallback, useContext, useMemo, useRef, type PropsWithChildren } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { minimizeAfterScroll } from '../lib/glassTabs';
import { useReducedMotion } from '../hooks/useReducedMotion';

/*
 * Minimize-on-scroll of the glass tab bar, after expo-glass-tabs by David Mokos (MIT).
 * A spring rather than a timing curve: the direction flips mid-way all the time and a spring
 * retargets keeping its speed. Critically damped, so the bar never overshoots its size.
 */
export const MINIMIZE_SPRING = { duration: 380, dampingRatio: 1 };

export interface TabBarMinimize {
  /** 0 = icons and labels, 1 = icons only. */
  progress: SharedValue<number>;
  /** Last requested target, so repeated scroll events never restart the spring. */
  target: SharedValue<number>;
  reducedMotion: boolean;
}

const MinimizeContext = createContext<TabBarMinimize | null>(null);

export function TabBarMinimizeProvider({ children }: PropsWithChildren) {
  const progress = useSharedValue(0);
  const target = useSharedValue(0);
  const reducedMotion = useReducedMotion();
  const state = useMemo(() => ({ progress, target, reducedMotion }), [progress, target, reducedMotion]);
  return <MinimizeContext.Provider value={state}>{children}</MinimizeContext.Provider>;
}

/** Shared state, or a local one for screens shown outside the tabs (the bar is not there to shrink). */
export function useTabBarMinimize(): TabBarMinimize {
  const shared = useContext(MinimizeContext);
  const progress = useSharedValue(0);
  const target = useSharedValue(0);
  const local = useMemo(() => ({ progress, target, reducedMotion: true }), [progress, target]);
  return shared ?? local;
}

/** Retarget the bar; a no-op when it is already heading there. With reduced motion it stays in full. */
export function setTabBarMinimized(state: TabBarMinimize, next: 0 | 1) {
  'worklet';
  const goal = state.reducedMotion ? 0 : next;
  if (state.target.value === goal) return;
  state.target.value = goal;
  state.progress.value = withSpring(goal, MINIMIZE_SPRING);
}

/**
 * `onScroll` for a tab screen's main list: shrinks the bar while scrolling down, restores it scrolling up.
 * Pass it with `scrollEventThrottle={16}`; a screen with its own handler calls it first.
 */
export function useTabBarScroll() {
  const state = useTabBarMinimize();
  const previous = useRef(0);
  return useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const { y, target } = minimizeAfterScroll(previous.current, contentOffset.y, contentSize.height - layoutMeasurement.height);
    previous.current = y;
    if (target !== null) setTabBarMinimized(state, target);
  }, [state]);
}
