import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useReducedMotion } from '../hooks/useReducedMotion';

const slide = { duration: 290, easing: Easing.bezier(0.32, 0.72, 0, 1) };

/** Start inside the actual window or portal, once its content is mounted. A nested
 * form can change depth in place, keeping fields and scroll state mounted. */
export default function PageEntrance({ children, nested = false, animateReturn = true }: { children: ReactNode; nested?: boolean; animateReturn?: boolean }) {
  const reduced = useReducedMotion();
  const { width } = useWindowDimensions();
  const previous = useRef<boolean | undefined>(undefined);
  const position = useSharedValue(reduced ? 0 : 1);
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = nested;
    if (reduced || (before && !nested && !animateReturn)) { position.set(0); return; }
    if (before === nested) return;
    position.set(before && !nested ? -1 : 1);
    position.set(withTiming(0, slide));
  }, [nested, reduced, position, animateReturn]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: width * position.get() }] }));
  return <Animated.View pointerEvents="box-none" style={[styles.page, style]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({ page: { flex: 1 } });
