import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import ActionButton from './ActionButton';
import { addCalendarDays, mondayOfCalendarWeek, weekCalendarDays } from '../lib/mealPlanCalendar';
import { formatCivilDate } from '../lib/civilDate';
import { typography, useThemedStyles, type ThemeColors } from '../theme';

interface Props { value: string; minDate: string; onChange: (date: string) => void; onClose: () => void }

/** The entire date row is a scalable touch target; choosing never writes to Mealie. */
export default function RandomPlanDatePicker({ value, minDate, onChange, onClose }: Props) {
  const { t, i18n } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const [week, setWeek] = useState(() => mondayOfCalendarWeek(new Date(`${value < minDate ? minDate : value}T12:00:00`)));
  const days = weekCalendarDays(week);
  const label = (day: Date) => day.toLocaleDateString(i18n.resolvedLanguage ?? i18n.language,
    { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const shift = (amount: number) => setWeek(current => addCalendarDays(current, amount));
  return <>
    <Text style={styles.copy}>{t('mealPlan.rangeEndHint')}</Text>
    <View style={styles.navigation}>
      <ActionButton compact icon="chevron-left" label={t('mealPlan.previousWeek')}
        disabled={formatCivilDate(days[0]) <= minDate} onPress={() => shift(-7)} />
      <Text style={styles.month}>{week.toLocaleDateString(i18n.resolvedLanguage ?? i18n.language, { month: 'long', year: 'numeric' })}</Text>
      <ActionButton compact icon="chevron-right" label={t('mealPlan.nextWeek')} onPress={() => shift(7)} />
    </View>
    {days.map(day => {
      const date = formatCivilDate(day);
      return <ActionButton key={date} label={label(day)} selected={date === value}
        disabled={date < minDate} onPress={() => { if (date >= minDate) onChange(date); }} />;
    })}
    <ActionButton appearance="plain" label={t('common.cancel')} onPress={onClose} />
  </>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  navigation: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  month: { flex: 1, textAlign: 'center', fontSize: typography.size.lg, fontWeight: typography.weight.semibold, color: colors.textPrimary },
  copy: { fontSize: typography.size.md, color: colors.textSecondary },
});
