import { useEffect, useMemo, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { MEAL_TIME_HOURS, MEAL_TIME_MINUTES, mealTimeFromClock, mealTimeParts } from '../lib/notifications/preferences';
import { WHEEL_CYCLES, wheelCenterRow, wheelValueIndex } from '../lib/timeWheel';
import { corners, typography, useThemedStyles, type ThemeColors } from '../theme';

const ROW = 48;
const VISIBLE = 5;
const pad = (value: number) => String(value).padStart(2, '0');

interface ColumnProps {
  values: readonly number[];
  value: number;
  label: string;
  onChange: (value: number) => void;
}

/**
 * One scrolling column that stops on a value; the middle row is the chosen one. It loops
 * like the iOS picker: after the last value comes the first again, in both directions.
 */
function WheelColumn({ values, value, label, onChange }: ColumnProps) {
  const styles = useThemedStyles(createStyles);
  const reducedMotion = useReducedMotion();
  const scroll = useRef<ScrollViewInstance>(null);
  const length = values.length;
  const index = Math.max(0, values.indexOf(value));
  // Absolute row the column shows or is moving to; it maps to `index` once settled.
  const row = useRef(wheelCenterRow(index, length));
  const rows = useMemo(() => Array.from({ length: WHEEL_CYCLES * length }, (_, position) => position), [length]);
  const choose = (target: number) => {
    row.current = target;
    scroll.current?.scrollTo({ y: target * ROW, animated: !reducedMotion });
    const next = values[wheelValueIndex(target, length)];
    if (next !== value) onChange(next);
  };
  const settle = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const stopped = Math.round(event.nativeEvent.contentOffset.y / ROW);
    const chosen = wheelValueIndex(stopped, length);
    // Back to the middle copy, invisibly: the same values are shown there.
    const centered = wheelCenterRow(chosen, length);
    row.current = centered;
    if (stopped !== centered) scroll.current?.scrollTo({ y: centered * ROW, animated: false });
    if (values[chosen] !== value) onChange(values[chosen]);
  };
  // Keeps the column on the chosen value when it is opened or changed from outside.
  useEffect(() => {
    if (wheelValueIndex(row.current, length) === index) return;
    row.current = wheelCenterRow(index, length);
    scroll.current?.scrollTo({ y: row.current * ROW, animated: false });
  }, [index, length]);

  return <View style={styles.column} accessible accessibilityRole="adjustable" accessibilityLabel={label}
    accessibilityValue={{ text: pad(value) }}
    accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
    onAccessibilityAction={({ nativeEvent }) => choose(row.current + (nativeEvent.actionName === 'increment' ? 1 : -1))}>
    <ScrollView ref={scroll} nestedScrollEnabled showsVerticalScrollIndicator={false} snapToInterval={ROW} decelerationRate="fast"
      contentContainerStyle={styles.columnContent} onLayout={() => scroll.current?.scrollTo({ y: row.current * ROW, animated: false })}
      onMomentumScrollEnd={settle}
      onScrollEndDrag={event => { if (Math.abs(event.nativeEvent.velocity?.y ?? 0) < 0.05) settle(event); }}>
      {rows.map(position => {
        const item = values[wheelValueIndex(position, length)];
        return <Pressable key={position} accessible={false} style={styles.row} onPress={() => choose(position)}>
          <Text maxFontSizeMultiplier={1.4} style={[styles.item, item === value && styles.itemChosen]}>{pad(item)}</Text>
        </Pressable>;
      })}
    </ScrollView>
  </View>;
}

interface Props {
  /** A stored meal time, e.g. "12:30". */
  time: string;
  onChange: (time: string) => void;
}

/**
 * The app's own time wheel, the same on iOS and Android: hours 05-23 and quarter hours,
 * in the app's colors. The chosen value sits in the highlighted middle row; tapping a
 * value or scrolling to it chooses it, and screen readers adjust each column.
 */
export default function TimeWheel({ time, onChange }: Props) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const { hour, minute } = mealTimeParts(time);
  return <View style={styles.wheel}>
    <View pointerEvents="none" style={styles.band} />
    <WheelColumn values={MEAL_TIME_HOURS} value={hour} label={t('mealPlan.wheelHours')}
      onChange={next => onChange(mealTimeFromClock(next, minute))} />
    <Text style={styles.colon} importantForAccessibility="no" accessibilityElementsHidden>:</Text>
    <WheelColumn values={MEAL_TIME_MINUTES} value={minute} label={t('mealPlan.wheelMinutes')}
      onChange={next => onChange(mealTimeFromClock(hour, next))} />
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  wheel: { height: ROW * VISIBLE, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, alignSelf: 'center' },
  band: {
    position: 'absolute', left: 0, right: 0, top: ROW * 2, height: ROW,
    borderRadius: corners.field, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background,
  },
  column: { width: 76, height: ROW * VISIBLE },
  columnContent: { paddingVertical: ROW * 2 },
  row: { height: ROW, alignItems: 'center', justifyContent: 'center' },
  item: { fontSize: typography.size.lg, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  itemChosen: { color: colors.accentText, fontWeight: typography.weight.bold },
  colon: { fontSize: typography.size.lg, fontWeight: typography.weight.bold, color: colors.textPrimary },
});
