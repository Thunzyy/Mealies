import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_NOTIFICATION_PREFERENCES, isMealTime, type MealReminderType, type NotificationPreferences, type Weekday } from '../lib/notifications/preferences';
import { resetDayMealHours, withMealHour } from '../lib/notifications/mealHours';
import { loadPreferences, resetMealHoursDay, saveMealHour, subscribeMealReminderSettings } from '../lib/notifications/service';

export type MealHourSettings = Pick<NotificationPreferences, 'mealHours' | 'mealHoursByDay'>;

const pickHours = ({ mealHours, mealHoursByDay }: MealHourSettings): MealHourSettings => ({ mealHours, mealHoursByDay });

/**
 * Meal hours chosen on this phone: the usual ones and the weekdays with their own.
 * The planning shows and edits them; Settings → Notifications uses the same stored
 * values for the meal reminders.
 */
export function useMealHours() {
  const { t } = useTranslation();
  const [hours, setHours] = useState<MealHourSettings>(() => pickHours(DEFAULT_NOTIFICATION_PREFERENCES));
  const [saving, setSaving] = useState(false);
  const alive = useRef(true);
  const read = useCallback(() => {
    loadPreferences().then(prefs => { if (alive.current) setHours(pickHours(prefs)); }, () => undefined);
  }, []);
  useEffect(() => {
    alive.current = true;
    read();
    // Settings or another screen saved new hours: show them here too.
    const stop = subscribeMealReminderSettings(read);
    return () => { alive.current = false; stop(); };
  }, [read]);

  /** Shows the change at once and saves it; resolves false (and shows the stored values again) when the save fails. */
  const save = useCallback(async (optimistic: (current: MealHourSettings) => MealHourSettings, write: (copy: Parameters<typeof saveMealHour>[2]) => Promise<NotificationPreferences>) => {
    setSaving(true);
    setHours(optimistic);
    try {
      await write({
        channel: t('appNotifications.channel'),
        planningTitle: t('appNotifications.planningTitle'), planningBody: t('appNotifications.planningBody'),
      });
      return true;
    } catch {
      read();
      return false;
    } finally {
      if (alive.current) setSaving(false);
    }
  }, [read, t]);

  /** Without `day`, changes the usual hour; with it, only that weekday's. */
  const changeHour = useCallback((type: MealReminderType, time: string, day?: Weekday) => !isMealTime(time) ? Promise.resolve(false) :
    save(current => withMealHour(current, type, time, day), copy => saveMealHour(type, time, copy, day)), [save]);
  const resetDay = useCallback((day: Weekday) =>
    save(current => resetDayMealHours(current, day), copy => resetMealHoursDay(day, copy)), [save]);

  return { hours, saving, changeHour, resetDay };
}
