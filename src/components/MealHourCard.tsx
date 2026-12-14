import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import AppSheet from './AppSheet';
import { weekdayName } from './MealHoursEditor';
import TimeWheel from './TimeWheel';
import { mealHourFor } from '../lib/notifications/mealHours';
import type { MealReminderType, NotificationPreferences, Weekday } from '../lib/notifications/preferences';

interface Props {
  hours: Pick<NotificationPreferences, 'mealHours' | 'mealHoursByDay'>;
  day: Weekday;
  meal: MealReminderType;
  saving: boolean;
  onChange: (type: MealReminderType, time: string, day?: Weekday) => Promise<boolean>;
  onClose: () => void;
}

export default function MealHourCard({ hours, day, meal, saving, onChange, onClose }: Props) {
  const { t, i18n } = useTranslation();
  const current = mealHourFor(hours, meal, day);
  const [draft, setDraft] = useState(current);
  const confirm = async () => {
    if (draft === current || await onChange(meal, draft, day)) onClose();
  };
  return <AppSheet visible title={t(`mealPlan.mealTypes.${meal}`)} subtitle={weekdayName(day, i18n.language)}
    busy={saving} onClose={onClose} confirm={{ label: t('common.ok'), loading: saving, onPress: confirm }}>
    <TimeWheel time={draft} onChange={setDraft} />
  </AppSheet>;
}
