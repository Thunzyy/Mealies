// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/animated-number.tsx,
// licensed under the GNU AGPL-3.0. Changes: a `style` instead of Tailwind classes.
import { useState } from 'react';
import type { StyleProp, TextStyle } from 'react-native';
import { RollingText } from './RollingText';
import { valueMagnitude } from '../../lib/rollingSlots';

/** A figure that changes under the reader, such as a serving count: it rolls up when the number grew
 * and down when it shrank, and changes at once under Reduce Motion. */
export function AnimatedNumber({ value, style }: { value: string; style?: StyleProp<TextStyle> }) {
  const [previous, setPrevious] = useState(value);
  const [rising, setRising] = useState(true);
  if (value !== previous) {
    setPrevious(value);
    setRising(valueMagnitude(value) >= valueMagnitude(previous));
  }
  return <RollingText style={style} rising={rising} value={value} />;
}
