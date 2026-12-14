import {
  isMealTime, MEAL_REMINDER_TYPES, pruneMealHoursByDay, WEEKDAYS,
  type MealReminderType, type NotificationPreferences, type Weekday,
} from './preferences';

type HourSettings = Pick<NotificationPreferences, 'mealHours' | 'mealHoursByDay'>;

/** Weekday of a civil `YYYY-MM-DD` date in expo numbering (1 = Sunday ... 7 = Saturday). */
export function weekdayOfDate(date: string): Weekday | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return undefined;
  // Noon keeps the calendar day across a midnight DST transition.
  const day = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  return Number.isNaN(day.getTime()) ? undefined : WEEKDAYS[day.getDay()];
}

/** The hour of one meal on one weekday: its own hour when set, otherwise the usual one. */
export function mealHourFor(prefs: HourSettings, type: MealReminderType, day: Weekday | undefined): string {
  return (day && prefs.mealHoursByDay[day]?.[type]) || prefs.mealHours[type];
}

export function mealHoursFor(prefs: HourSettings, day: Weekday | undefined) {
  return { breakfast: mealHourFor(prefs, 'breakfast', day), lunch: mealHourFor(prefs, 'lunch', day), dinner: mealHourFor(prefs, 'dinner', day), snack: mealHourFor(prefs, 'snack', day) };
}

/** True when this weekday has its own hour for the meal. */
export function isDayMealHour(prefs: HourSettings, type: MealReminderType, day: Weekday): boolean {
  return Boolean(prefs.mealHoursByDay[day]?.[type]);
}

export function hasDayMealHours(prefs: HourSettings, day: Weekday): boolean {
  return MEAL_REMINDER_TYPES.some(type => isDayMealHour(prefs, type, day));
}

/**
 * Sets one meal hour: the usual one without `day`, otherwise only that weekday's.
 * Days with their own hour keep it when the usual hour changes.
 */
export function withMealHour<P extends HourSettings>(prefs: P, type: MealReminderType, time: string, day?: Weekday): P {
  if (!isMealTime(time)) throw new RangeError(`Invalid meal time: ${time}`);
  if (day === undefined) {
    const mealHours = { ...prefs.mealHours, [type]: time };
    return { ...prefs, mealHours, mealHoursByDay: pruneMealHoursByDay(prefs.mealHoursByDay, mealHours) };
  }
  const byDay = { ...prefs.mealHoursByDay, [day]: { ...prefs.mealHoursByDay[day], [type]: time } };
  return { ...prefs, mealHoursByDay: pruneMealHoursByDay(byDay, prefs.mealHours) };
}

/** Gives a weekday the usual hours back. */
export function resetDayMealHours<P extends HourSettings>(prefs: P, day: Weekday): P {
  if (!prefs.mealHoursByDay[day]) return prefs;
  const mealHoursByDay = { ...prefs.mealHoursByDay };
  delete mealHoursByDay[day];
  return { ...prefs, mealHoursByDay };
}
