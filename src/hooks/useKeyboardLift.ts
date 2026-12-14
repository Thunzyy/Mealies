import { useEffect } from 'react';
import { Keyboard, Platform, useWindowDimensions, type KeyboardEvent } from 'react-native';
import { Easing, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

// The iOS keyboard settles fast then slows down; this curve and its reported duration keep what
// rides on it in step, where KeyboardAvoidingView jumped first and caught up after the keyboard.
const KEYBOARD_EASING = Easing.out(Easing.quad);
const FALLBACK_DURATION = 250;

/**
 * How far the iOS keyboard covers the bottom of the window, animated from the keyboard's own "will"
 * events so it starts with the keyboard. Android resizes the window itself, so it stays at 0 there.
 */
export function useKeyboardLift(): SharedValue<number> {
  const lift = useSharedValue(0);
  const { height } = useWindowDimensions();
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const move = (event: KeyboardEvent) => {
      const covered = Math.max(0, height - event.endCoordinates.screenY);
      lift.value = withTiming(covered, { duration: event.duration || FALLBACK_DURATION, easing: KEYBOARD_EASING });
    };
    const subscriptions = [Keyboard.addListener('keyboardWillChangeFrame', move), Keyboard.addListener('keyboardWillHide', move)];
    return () => subscriptions.forEach(subscription => subscription.remove());
  }, [lift, height]);
  return lift;
}
