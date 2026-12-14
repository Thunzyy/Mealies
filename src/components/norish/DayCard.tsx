// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/day-card.tsx,
// licensed under the GNU AGPL-3.0. Changes: theme colours through StyleSheet, the day named by the caller
// (Today / Tomorrow / weekday, as Planning names it) with its short date after it, a pressable title for the
// day's meal hours, the caller's actions in place of Norish's "+", and the meals as children, so Planning
// keeps its three meals, snacks, hours and actions.
import type { ReactNode } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, type ViewProps } from 'react-native';
import { layout, useThemedStyles, type ThemeColors } from '../../theme';

/** Norish's day title: the day's name (in the accent for today) and its date after it, on one line. */
export function DayTitle({ title, date, today, fullDate, onPress, actionLabel }: {
  title: string;
  date: string;
  today: boolean;
  /** Spoken in place of the two lines, the whole date. */
  fullDate: string;
  onPress?: () => void;
  actionLabel?: string;
}) {
  const styles = useThemedStyles(createStyles);
  const content = <>
    <Text numberOfLines={1} style={[styles.title, today && styles.todayTitle]}>{title}</Text>
    <Text numberOfLines={1} style={styles.date}>{date}</Text>
  </>;
  return onPress ? <TouchableOpacity accessibilityRole="button" accessibilityLabel={actionLabel ?? fullDate} onPress={onPress}
    style={[styles.titleRow, styles.pressable]}>{content}</TouchableOpacity>
    : <View accessible accessibilityRole="header" accessibilityLabel={fullDate} style={styles.titleRow}>{content}</View>;
}

/** A day as a sand card: its title and actions on one line, then what is planned; today carries a 2 pt accent ring. */
export function DayCard({ title, date, fullDate, today, compact = false, actions, onTitlePress, titleActionLabel, onLayout, testID, children }: {
  title: string;
  /** Planning's compact view: a shorter header. */
  compact?: boolean;
  date: string;
  fullDate: string;
  today: boolean;
  actions?: ReactNode;
  onTitlePress?: () => void;
  titleActionLabel?: string;
  onLayout?: ViewProps['onLayout'];
  testID?: string;
  children?: ReactNode;
}) {
  const styles = useThemedStyles(createStyles);
  return <View style={styles.card} onLayout={onLayout} testID={testID}>
    {today ? <View pointerEvents="none" style={styles.todayRing} /> : null}
    <View style={[styles.header, compact && styles.compactHeader]}>
      <DayTitle title={title} date={date} today={today} fullDate={fullDate} onPress={onTitlePress} actionLabel={titleActionLabel} />
      {actions}
    </View>
    {children}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  // Norish: bg-sand rounded-3xl pr-2 pl-3.5.
  card: { backgroundColor: colors.sand, borderRadius: 24, paddingLeft: 14, paddingRight: 8, paddingBottom: 8 },
  todayRing: { ...StyleSheet.absoluteFill, borderRadius: 24, borderWidth: 2, borderColor: colors.outline },
  header: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 8 },
  compactHeader: { minHeight: layout.touchTarget },
  titleRow: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  pressable: { minHeight: layout.touchTarget, alignItems: 'center' },
  title: { flexShrink: 0, fontSize: 17, fontWeight: '600', color: colors.textPrimary, textTransform: 'capitalize' },
  todayTitle: { color: colors.accentText },
  date: { flexShrink: 1, fontSize: 15, color: colors.textSecondary },
});
