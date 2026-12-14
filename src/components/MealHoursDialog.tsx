import { useTranslation } from 'react-i18next';
import AppSheet from './AppSheet';
import MealHourCard from './MealHourCard';
import MealHoursEditor, { weekdayName } from './MealHoursEditor';
import type { MealReminderType, NotificationPreferences, Weekday } from '../lib/notifications/preferences';

interface Props {
  hours: Pick<NotificationPreferences, 'mealHours' | 'mealHoursByDay'>;
  /** The weekday whose hours are edited, e.g. a day card of the planning. */
  initialDay?: Weekday;
  /** Only this meal of that day, the one whose hour was tapped. */
  meal?: MealReminderType;
  saving: boolean;
  onChange: (type: MealReminderType, time: string, day?: Weekday) => Promise<boolean>;
  onResetDay: (day: Weekday) => Promise<boolean>;
  onClose: () => void;
}

export default function MealHoursDialog({ hours, initialDay, meal, saving, onChange, onResetDay, onClose }: Props) {
  const { t, i18n } = useTranslation();
  if (meal && initialDay !== undefined) {
    return <MealHourCard hours={hours} day={initialDay} meal={meal} saving={saving} onChange={onChange} onClose={onClose} />;
  }
  const day = initialDay === undefined ? undefined : weekdayName(initialDay, i18n.language);
  const title = day === undefined ? t('mealPlan.mealHours')
    : meal ? `${t(`mealPlan.mealTypes.${meal}`)} · ${day}` : `${t('mealPlan.mealHours')} · ${day}`;
  return <AppSheet visible busy={saving} title={title} onClose={onClose}>
    <MealHoursEditor hours={hours} initialDay={initialDay} meal={meal} fixedDay={initialDay !== undefined}
      disabled={saving} onChange={onChange} onResetDay={onResetDay} />
  </AppSheet>;
}
