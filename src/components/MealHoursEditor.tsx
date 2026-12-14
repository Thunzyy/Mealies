import { useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import ActionButton from './ActionButton';
import type { DropdownOption } from './DropdownMenu';
import MealTimeStepper from './MealTimeStepper';
import { HouseholdChoice } from './settings/HouseholdControls';
import { hasDayMealHours, isDayMealHour, mealHourFor } from '../lib/notifications/mealHours';
import { MEAL_REMINDER_TYPES, WEEKDAYS, type MealReminderType, type NotificationPreferences, type Weekday } from '../lib/notifications/preferences';
import { layout, useThemedStyles } from '../theme';

type DayKey = 'all' | `${Weekday}`;

interface Props {
  hours: Pick<NotificationPreferences, 'mealHours' | 'mealHoursByDay'>;
  /** The weekday shown first; the usual hours otherwise. */
  initialDay?: Weekday;
  /** Shows only this meal, without the day picker. */
  meal?: MealReminderType;
  /** Edits `initialDay` alone, without the day picker. */
  fixedDay?: boolean;
  disabled?: boolean;
  /** Without `day`, the usual hour changes; with it, only that weekday's. Resolve false when nothing was saved. */
  onChange: (type: MealReminderType, time: string, day?: Weekday) => Promise<boolean | void>;
  onResetDay: (day: Weekday) => Promise<boolean | void>;
}

/** The weekday's name in the interface language. 1 November 2026 is a Sunday, matching weekday 1 in expo-notifications. */
export function weekdayName(day: Weekday, language: string): string {
  return new Date(2026, 10, day, 12).toLocaleDateString(language, { weekday: 'long' });
}

// Weeks start on Monday in the app's languages; expo numbers Sunday as 1.
const WEEK_ORDER: readonly Weekday[] = [...WEEKDAYS.slice(1), WEEKDAYS[0]];

/**
 * The usual meal hours, and any weekday that differs. Choosing a day shows its hours:
 * a change there applies to that day only, and the day can take the usual hours back.
 */
export default function MealHoursEditor({ hours, initialDay, meal, fixedDay, disabled, onChange, onResetDay }: Props) {
  const { t, i18n } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const [selected, setSelected] = useState<DayKey>(initialDay ? `${initialDay}` : 'all');
  // One time wheel at a time: opening another meal's wheel cancels the open one.
  const [openWheel, setOpenWheel] = useState<MealReminderType>();
  const day = WEEKDAYS.find(item => `${item}` === selected);
  const dayName = (item: Weekday) => weekdayName(item, i18n.language);
  const options: DropdownOption<DayKey>[] = [
    { key: 'all', label: t('mealPlan.everyDay') },
    ...WEEK_ORDER.map((item): DropdownOption<DayKey> => ({ key: `${item}`, label: dayName(item) })),
  ];
  const announce = (text: string) => { if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(text); };

  return <View style={styles.editor}>
    {!meal && !fixedDay && <HouseholdChoice label={t('mealPlan.hoursDay')} options={options} value={selected} disabled={disabled} onChange={value => { setOpenWheel(undefined); setSelected(value); }} chevron={false} />}
    {MEAL_REMINDER_TYPES.filter(type => !meal || type === meal).map(type => {
      const label = t(`mealPlan.mealTypes.${type}`);
      const own = day !== undefined && isDayMealHour(hours, type, day);
      return <MealTimeStepper key={type} meal={label} mealType={type} time={mealHourFor(hours, type, day)} disabled={disabled}
        open={openWheel === type} onOpenChange={open => setOpenWheel(open ? type : undefined)}
        note={own ? t('mealPlan.usualHour', { time: hours.mealHours[type] }) : undefined}
        onChange={time => {
          return onChange(type, time, day).then(saved => {
            if (saved !== false) announce([label, day && dayName(day), time].filter(Boolean).join(' · '));
            return saved;
          });
        }} />;
    })}
    {!meal && day !== undefined && hasDayMealHours(hours, day) && <ActionButton icon="refresh" label={t('mealPlan.resetDay')}
      accessibilityLabel={`${t('mealPlan.resetDay')} · ${dayName(day)}`} disabled={disabled}
      onPress={() => {
        void onResetDay(day).then(saved => { if (saved !== false) announce(`${dayName(day)} · ${t('mealPlan.everyDay')}`); });
      }} />}
  </View>;
}

const createStyles = () => StyleSheet.create({
  editor: { gap: layout.cardGap },
});
