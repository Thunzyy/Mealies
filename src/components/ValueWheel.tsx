import { useEffect, useMemo, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { typography, useThemedStyles, type ThemeColors } from '../theme';

export const WHEEL_ROW = 44;
export const WHEEL_VISIBLE = 5;

interface Props {
  values: readonly number[];
  value: number;
  onChange: (value: number) => void;
  /** Spoken name of the column, e.g. "Year of birth". */
  label: string;
  format?: (value: number) => string;
  width?: number;
}

/**
 * One scrolling column of numbers that stops on a value; the middle row is the chosen one. Unlike
 * the meal-time wheel it does not loop: years, heights and weights have a first and a last value.
 * Tapping a value or scrolling to it chooses it; screen readers adjust it with increment/decrement.
 */
export default function ValueWheel({ values, value, onChange, label, format = String, width = 76 }: Props) {
  const styles = useThemedStyles(createStyles);
  const reducedMotion = useReducedMotion();
  const scroll = useRef<ScrollViewInstance>(null);
  const index = Math.max(0, values.indexOf(value));
  const settled = useRef(index);
  const items = useMemo(() => [...values], [values]);
  const choose = (target: number) => {
    const next = Math.max(0, Math.min(items.length - 1, target));
    settled.current = next;
    scroll.current?.scrollTo({ y: next * WHEEL_ROW, animated: !reducedMotion });
    if (items[next] !== value) onChange(items[next]);
  };
  const settle = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const stopped = Math.max(0, Math.min(items.length - 1, Math.round(event.nativeEvent.contentOffset.y / WHEEL_ROW)));
    settled.current = stopped;
    if (items[stopped] !== value) onChange(items[stopped]);
  };
  // Keeps the column on the chosen value when it changes from outside.
  useEffect(() => {
    if (settled.current === index) return;
    settled.current = index;
    scroll.current?.scrollTo({ y: index * WHEEL_ROW, animated: false });
  }, [index]);

  return <View style={[styles.column, { width }]} accessible accessibilityRole="adjustable" accessibilityLabel={label}
    accessibilityValue={{ text: format(value) }}
    accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
    onAccessibilityAction={({ nativeEvent }) => choose(settled.current + (nativeEvent.actionName === 'increment' ? 1 : -1))}>
    <ScrollView ref={scroll} nestedScrollEnabled showsVerticalScrollIndicator={false} snapToInterval={WHEEL_ROW} decelerationRate="fast"
      contentContainerStyle={styles.content} onLayout={() => scroll.current?.scrollTo({ y: settled.current * WHEEL_ROW, animated: false })}
      onMomentumScrollEnd={settle}
      onScrollEndDrag={event => { if (Math.abs(event.nativeEvent.velocity?.y ?? 0) < 0.05) settle(event); }}>
      {items.map((item, position) => <Pressable key={item} accessible={false} style={styles.row} onPress={() => choose(position)}>
        <Text maxFontSizeMultiplier={1.4} style={[styles.item, item === value && styles.itemChosen]}>{format(item)}</Text>
      </Pressable>)}
    </ScrollView>
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  column: { height: WHEEL_ROW * WHEEL_VISIBLE },
  content: { paddingVertical: WHEEL_ROW * Math.floor(WHEEL_VISIBLE / 2) },
  row: { height: WHEEL_ROW, alignItems: 'center', justifyContent: 'center' },
  item: { fontSize: typography.size.lg, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  itemChosen: { color: colors.accentText, fontWeight: typography.weight.bold },
});
