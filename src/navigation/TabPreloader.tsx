import { useEffect, useRef } from 'react';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { PRELOAD_DELAY, PRELOAD_STEP, tabsToPreload } from '../lib/tabPreload';

/**
 * Once the app has shown its first tab, mounts the other tabs one by one in the background
 * (React Navigation's `preload`), so their screens and first reads are ready when they are opened.
 * Launch is untouched: nothing starts before PRELOAD_DELAY.
 */
export default function TabPreloader({ state, navigation }: Pick<BottomTabBarProps, 'state' | 'navigation'>) {
  const started = useRef(false);
  const latest = useRef({ state, navigation });
  latest.current = { state, navigation };
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const { state: first } = latest.current;
    tabsToPreload(first.routes, first.routes[first.index]?.key ?? '').forEach((name, index) => {
      timers.push(setTimeout(() => latest.current.navigation.preload(name), PRELOAD_DELAY + index * PRELOAD_STEP));
    });
    return () => {
      timers.forEach(clearTimeout);
      started.current = false;
    };
  }, []);
  return null;
}
