// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/lib/motion/ease.ts and
// lib/motion/timed.ts, licensed under the GNU AGPL-3.0. Changes: only the ease-out and the timed move the
// drag list uses, gathered beside it; withTiming's default easing named where none is given.
import { cubicBezier, Easing, ReduceMotion, withTiming, type EasingFunction } from 'react-native-reanimated';

/** The drag's ease-out: quick to start, settling into its end. */
export const EASE_OUT = Easing.out(Easing.cubic);
/** `EASE_OUT` as a CSS transition's timing function. */
export const EASE_OUT_CSS = cubicBezier(0.33, 1, 0.68, 1);

/** A timed move to `to`; Reduce Motion snaps it to its end. */
export function timedTo(to: number, durationMs: number, easing?: EasingFunction, callback?: (finished?: boolean) => void) {
  'worklet';
  return withTiming(to, { duration: durationMs, reduceMotion: ReduceMotion.System, easing: easing ?? Easing.inOut(Easing.quad) }, callback);
}
