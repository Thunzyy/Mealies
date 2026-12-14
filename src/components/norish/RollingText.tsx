// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/rolling-text.tsx
// and lib/motion/spring.ts, licensed under the GNU AGPL-3.0. Changes: a `style` instead of Tailwind
// classes, the app's reduced-motion hook, and the spring written here.
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import Animated, { LayoutAnimationConfig, useSharedValue, withSpring } from 'react-native-reanimated';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { toSlots } from '../../lib/rollingSlots';

// Critically damped: a digit settles without overshooting.
const SPRING = { damping: 30, stiffness: 260, mass: 1 };

/** A layout animation moving a character from one place and opacity to another, on the kit's spring. */
function slide(fromY: number, toY: number, fromOpacity: number, toOpacity: number) {
  'worklet';
  return {
    initialValues: { transform: [{ translateY: fromY }], opacity: fromOpacity },
    animations: {
      transform: [{ translateY: withSpring(toY, SPRING) }],
      opacity: withSpring(toOpacity, { ...SPRING, overshootClamping: true }),
    },
  };
}

/** One character's place: a changed character rolls out and the new one rolls in. */
function Slot({ character, rising, style }: { character: string; rising: boolean; style?: StyleProp<TextStyle> }) {
  const height = useSharedValue(0);
  return <View style={styles.slot}>
    {/* In flow, unseen: sizes the slot for the rolling characters on top. */}
    <Text style={[style, styles.tabular, styles.unseen]} onLayout={event => height.set(event.nativeEvent.layout.height)}>{character}</Text>
    <Animated.Text key={character} style={[style, styles.tabular, styles.over]}
      entering={() => {
        'worklet';
        return slide(rising ? height.get() : -height.get(), 0, 0, 1);
      }}
      exiting={() => {
        'worklet';
        return slide(0, rising ? -height.get() : height.get(), 1, 0);
      }}>
      {character}
    </Animated.Text>
  </View>;
}

/** A number whose characters roll like an odometer: unchanged ones stay still, the rest travel the
 * way the value moved; under Reduce Motion it is plain text that changes at once. Only the part that
 * changes belongs in here, not the word beside it. */
export function RollingText({ value, rising, slots, growth = 'start', style }: {
  value: string;
  /** Whether the value moved forward, so the characters roll up. */
  rising: boolean;
  /** Slots to render whatever the value's length, so none is made or lost mid-roll. */
  slots?: number;
  /** Where the value grows: a number at its start, a word at its end, keeping its real spaces. */
  growth?: 'start' | 'end';
  /** The text's size, weight and colour. */
  style?: StyleProp<TextStyle>;
}) {
  const reduceMotion = useReducedMotion();
  if (reduceMotion) return <Text style={[style, styles.tabular]}>{value}</Text>;
  // A figure space is a digit wide, so an empty number slot holds the row's width.
  const characters = growth === 'end' ? toSlots(value, slots, 'left') : toSlots(value, slots, 'right', '\u2007');
  // One label for the row: read per character it would say "five, zero".
  return <View accessible accessibilityLabel={value} style={styles.row}>
    <LayoutAnimationConfig skipEntering>
      {characters.map((character, index) => (
        // A slot is its place from where the value grows, so a character rolls in place.
        <Slot key={growth === 'end' ? index : characters.length - index} character={character} rising={rising} style={style} />
      ))}
    </LayoutAnimationConfig>
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  slot: { overflow: 'hidden' },
  tabular: { fontVariant: ['tabular-nums'] },
  unseen: { opacity: 0 },
  over: { position: 'absolute', top: 0, left: 0 },
});
