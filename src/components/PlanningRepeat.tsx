import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import ActionButton from './ActionButton';
import AppIcon from './AppIcon';
import { addCalendarDays, mondayOfCalendarWeek } from '../lib/mealPlanCalendar';
import { REPEAT_WEEKS, repeatDates, type RepeatFrequency, type RepeatPlan } from '../lib/mealPlanRepeat';
import { corners, layout, spacing, typography, useThemedStyles, type ThemeColors } from '../theme';

interface Props {
  start: string;
  value: RepeatPlan;
  open: boolean;
  disabled?: boolean;
  onToggle: () => void;
  onChange: (plan: RepeatPlan) => void;
}

const FREQUENCIES: readonly RepeatFrequency[] = ['once', 'daily', 'days'];
const frequencyKey = { once: 'mealPlan.repeatOnce', daily: 'mealPlan.repeatDaily', days: 'mealPlan.repeatDays' } as const;

/** Collapsed by default: most additions are for one day. Nothing is written from here. */
export default function PlanningRepeat({ start, value, open, disabled, onToggle, onChange }: Props) {
  const { t, i18n } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const locale = i18n.resolvedLanguage ?? i18n.language;
  // Monday-first, like the planning strip.
  const week = Array.from({ length: 7 }, (_, index) => addCalendarDays(mondayOfCalendarWeek(new Date(`${start}T12:00:00`)), index));
  const dates = repeatDates(start, value);
  const weeksLabel = t('mealPlan.repeatWeeks', { count: value.weeks });
  const chosenDays = week.filter(day => value.weekdays.includes(day.getDay()))
    .map(day => day.toLocaleDateString(locale, { weekday: 'short' })).join(', ');
  const summary = value.frequency === 'once' ? t('mealPlan.repeatOnce')
    : `${value.frequency === 'daily' ? t('mealPlan.repeatDaily') : chosenDays || t('mealPlan.repeatDays')} · ${weeksLabel}`;
  const dateLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  // At least one day stays chosen, so a choice always has somewhere to go.
  const toggleDay = (weekday: number) => {
    const weekdays = value.weekdays.includes(weekday) ? value.weekdays.filter(day => day !== weekday) : [...value.weekdays, weekday];
    if (weekdays.length) onChange({ ...value, weekdays });
  };

  return <View style={styles.container}>
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${t('mealPlan.repeat')}, ${summary}`}
      accessibilityState={{ expanded: open, disabled }} disabled={disabled} onPress={onToggle} style={[styles.row, disabled && styles.disabled]}>
      <AppIcon name="repeat" size={20} />
      <Text style={styles.rowLabel}>{t('mealPlan.repeat')}</Text>
      <Text numberOfLines={2} style={styles.rowValue}>{summary}</Text>
      <AppIcon name={open ? 'chevron-up' : 'chevron-down'} size={18} />
    </TouchableOpacity>
    {open && <View style={styles.panel}>
      <View style={styles.choices}>
        {FREQUENCIES.map(frequency => <ActionButton key={frequency} label={t(frequencyKey[frequency])}
          selected={value.frequency === frequency}
          disabled={disabled} onPress={() => onChange({ ...value, frequency })} />)}
      </View>
      {value.frequency === 'days' && <View style={styles.days}>
        {week.map(day => {
          const weekday = day.getDay();
          const checked = value.weekdays.includes(weekday);
          return <TouchableOpacity key={weekday} accessibilityRole="checkbox" accessibilityState={{ checked, disabled }}
            accessibilityLabel={day.toLocaleDateString(locale, { weekday: 'long' })} disabled={disabled}
            onPress={() => toggleDay(weekday)} style={[styles.day, checked && styles.dayChecked]}>
            <Text style={[styles.dayText, checked && styles.dayTextChecked]}>
              {day.toLocaleDateString(locale, { weekday: 'short' })}
            </Text>
          </TouchableOpacity>;
        })}
      </View>}
      {value.frequency !== 'once' && <View style={styles.choices}>
        {REPEAT_WEEKS.map(weeks => <ActionButton key={weeks} label={t('mealPlan.repeatWeeks', { count: weeks })}
          selected={value.weeks === weeks}
          disabled={disabled} onPress={() => onChange({ ...value, weeks })} />)}
      </View>}
      {value.frequency !== 'once' && <Text accessibilityLiveRegion="polite" style={styles.summary}>
        {dates.length ? t('mealPlan.repeatSummary', { count: dates.length, start: dateLabel(dates[0]), end: dateLabel(dates[dates.length - 1]) })
          : t('mealPlan.repeatNoDay')}
      </Text>}
    </View>}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { gap: spacing.sm },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: 16, paddingVertical: 12,
    borderRadius: corners.field, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  disabled: { opacity: 0.55 },
  rowLabel: { color: colors.textPrimary, fontSize: typography.size.md, fontWeight: typography.weight.semibold },
  rowValue: { flex: 1, minWidth: 0, textAlign: 'right', color: colors.textSecondary, fontSize: typography.size.md },
  panel: { gap: spacing.md },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  day: { flexGrow: 1, flexBasis: '22%', minWidth: 64, minHeight: layout.touchTarget, flexDirection: 'row', gap: 4,
    paddingHorizontal: spacing.sm, alignItems: 'center', justifyContent: 'center', borderRadius: corners.pill,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  dayChecked: { backgroundColor: colors.primaryLight, borderColor: colors.outline, borderWidth: 2 },
  dayText: { fontSize: typography.size.md, color: colors.textSecondary },
  dayTextChecked: { color: colors.accentText, fontWeight: typography.weight.bold },
  summary: { color: colors.textSecondary, fontSize: typography.size.sm, lineHeight: 19 },
});
