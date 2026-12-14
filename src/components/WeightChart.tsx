import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import type { TrendPoint } from '../lib/weightLog';
import { typography, useTheme, useThemedStyles, type ThemeColors } from '../theme';

interface Props {
  points: TrendPoint[];
  targetKg?: number;
  /** Spoken summary; the chart itself is hidden from screen readers. */
  accessibilityLabel: string;
  formatKg: (kg: number) => string;
  formatDate: (date: string) => string;
}

const HEIGHT = 170;
const PAD = { top: 12, bottom: 12, left: 4, right: 4 };
const day = (date: string) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));

/** Weigh-ins as dots, the smoothed trend as a line and the target weight as a dashed line. */
export default function WeightChart({ points, targetKg, accessibilityLabel, formatKg, formatDate }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [width, setWidth] = useState(0);
  if (!points.length) return null;
  const values = points.flatMap(point => [point.kg, point.trend]);
  // The target joins the scale only when it is close enough not to flatten the curve.
  const spread = Math.max(...values) - Math.min(...values);
  const showTarget = targetKg != null && (targetKg >= Math.min(...values) - Math.max(2, spread) && targetKg <= Math.max(...values) + Math.max(2, spread));
  const all = showTarget ? [...values, targetKg!] : values;
  let min = Math.min(...all); let max = Math.max(...all);
  if (max - min < 1) { min -= 0.5; max += 0.5; }
  const first = day(points[0].date); const last = day(points.at(-1)!.date);
  const plotWidth = Math.max(1, width - PAD.left - PAD.right);
  const x = (date: string) => PAD.left + (last === first ? plotWidth / 2 : (day(date) - first) / (last - first) * plotWidth);
  const y = (kg: number) => PAD.top + (max - kg) / (max - min) * (HEIGHT - PAD.top - PAD.bottom);
  return <View accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel} style={styles.box}>
    <View style={styles.scale} importantForAccessibility="no-hide-descendants">
      <Text style={styles.axis}>{formatKg(max)}</Text>
      <Text style={styles.axis}>{formatKg(min)}</Text>
    </View>
    <View style={styles.plot} onLayout={event => setWidth(event.nativeEvent.layout.width)} importantForAccessibility="no-hide-descendants">
      {width > 0 && <Svg width={width} height={HEIGHT}>
        <Line x1={PAD.left} x2={width - PAD.right} y1={y(max)} y2={y(max)} stroke={colors.border} strokeWidth={1} />
        <Line x1={PAD.left} x2={width - PAD.right} y1={y(min)} y2={y(min)} stroke={colors.border} strokeWidth={1} />
        {showTarget && <Line x1={PAD.left} x2={width - PAD.right} y1={y(targetKg!)} y2={y(targetKg!)}
          stroke={colors.textSecondary} strokeWidth={1.5} strokeDasharray="6 5" />}
        {points.map(point => <Circle key={point.date} cx={x(point.date)} cy={y(point.kg)} r={3} fill={colors.textDisabled} />)}
        {points.length > 1 && <Polyline points={points.map(point => `${x(point.date)},${y(point.trend)}`).join(' ')}
          fill="none" stroke={colors.primary} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />}
        <Circle cx={x(points.at(-1)!.date)} cy={y(points.at(-1)!.trend)} r={5} fill={colors.primary} />
      </Svg>}
      <View style={styles.dates}>
        <Text style={styles.axis}>{formatDate(points[0].date)}</Text>
        {points.length > 1 && <Text style={styles.axis}>{formatDate(points.at(-1)!.date)}</Text>}
      </View>
    </View>
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  box: { flexDirection: 'row', gap: 6 },
  scale: { height: HEIGHT, justifyContent: 'space-between', paddingVertical: PAD.top - 8 },
  plot: { flex: 1, minWidth: 0 },
  dates: { flexDirection: 'row', justifyContent: 'space-between' },
  axis: { fontSize: typography.size.xs, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
});
