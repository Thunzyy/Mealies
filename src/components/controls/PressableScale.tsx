// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/pressable-scale.tsx,
// lib/motion/press-scale.ts and settle-to.ts, licensed under the GNU AGPL-3.0. Changes: the app's
// reduced-motion hook (no dip at all under Reduce Motion), and a `style` that sits beside the scale.
import { useEffect, useRef, type ComponentProps } from 'react';
import { Pressable, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useReducedMotion } from '../../hooks/useReducedMotion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** The scale a pressed control springs to. */
const PRESSED = 0.96;
/** How long a finger rests before the control dips: a touch that scrolls or swipes away sooner is not a press. */
const PRESS_DELAY_MS = 90;
/** How long a quick tap's dip lasts before it springs back. */
const TAP_DIP_MS = 70;
/** Critically damped and clamped: the control settles without overshooting. */
const SPRING = { damping: 30, stiffness: 260, mass: 1, overshootClamping: true };

/** Press feedback: `press(true)` on touch, `press(false)` on lift or cancel, `press(false, true)` on a
 * tap. A held press dips, a quick tap dips and returns, a scroll or swipe plays nothing. */
export function usePressScale() {
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const phase = useRef<'idle' | 'waiting' | 'dipped' | 'done'>('idle');
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const settle = (to: number) => scale.set(withSpring(to, SPRING));

  useEffect(() => () => clearTimeout(timer.current), []);

  return {
    style,
    press: (down: boolean, tapped = false) => {
      const current = phase.current;
      clearTimeout(timer.current);
      if (reduceMotion) return;
      if (down) {
        phase.current = 'waiting';
        timer.current = setTimeout(() => { phase.current = 'dipped'; settle(PRESSED); }, PRESS_DELAY_MS);
      } else if (current === 'dipped') {
        phase.current = 'done';
        settle(1);
      } else if (current !== 'done' && tapped) {
        phase.current = 'done';
        settle(PRESSED);
        timer.current = setTimeout(() => settle(1), TAP_DIP_MS);
      } else {
        phase.current = tapped ? 'done' : 'idle';
      }
    },
  };
}

/** A Pressable that springs smaller under the finger. */
export function PressableScale({ style, onPress, onPressIn, onPressOut, ...props }:
  Omit<ComponentProps<typeof Pressable>, 'style'> & { style?: StyleProp<ViewStyle> }) {
  const { style: scaled, press } = usePressScale();
  return <AnimatedPressable {...props} style={[style, scaled]}
    onPress={event => { press(false, true); onPress?.(event); }}
    onPressIn={event => { press(true); onPressIn?.(event); }}
    onPressOut={event => { press(false); onPressOut?.(event); }} />;
}
