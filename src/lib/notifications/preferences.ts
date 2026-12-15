import { z } from 'zod';

/** Local reminder preferences. Pure helpers so scheduling rules stay testable. */
export const REMINDER_TIMES = ['07:30', '11:00', '17:30', '18:30', '19:30'] as const;
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const; // expo-notifications: 1 = Sunday ... 7 = Saturday
export type ReminderTime = (typeof REMINDER_TIMES)[number];
export type Weekday = (typeof WEEKDAYS)[number];

export const MEAL_REMINDER_TYPES = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export type MealReminderType = (typeof MEAL_REMINDER_TYPES)[number];
/** How long before the meal the reminder fires: 15 min, at the meal time, or the recipe's own duration. */
export const MEAL_LEADS = ['early', 'onTime', 'recipe'] as const;
export type MealLead = (typeof MEAL_LEADS)[number];

/** Hours that differ from the usual ones on one weekday (expo numbering, 1 = Sunday). */
export type MealHoursByDay = Partial<Record<Weekday, Partial<Record<MealReminderType, string>>>>;

export interface NotificationPreferences {
  mealReminder: boolean;
  /** The usual hours, used on every day without its own. */
  mealHours: Record<MealReminderType, string>;
  mealHoursByDay: MealHoursByDay;
  mealLead: MealLead;
  planningReminder: boolean;
  planningDay: Weekday;
  planningTime: ReminderTime;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  mealReminder: true,
  mealHours: { breakfast: '08:00', lunch: '12:30', dinner: '19:30', snack: '16:00' },
  mealHoursByDay: {},
  mealLead: 'early',
  planningReminder: true,
  planningDay: 1,
  planningTime: '18:30',
};

export const REMINDER_CHANNEL = 'reminders';
/** Legacy daily reminder: still cancelled so older installs lose it. */
export const MEAL_REMINDER_ID = 'mealie.reminder.meal';
export const MEAL_REMINDER_PREFIX = 'mealie.reminder.meal.';
export const PLANNING_REMINDER_ID = 'mealie.reminder.planning';

const MEAL_TIME_PATTERN = /^(0[5-9]|1\d|2[0-3]):(00|15|30|45)$/;

/** A meal hour the app stores: a quarter hour between 05:00 and 23:45. */
export function isMealTime(value: string): boolean {
  return MEAL_TIME_PATTERN.test(value);
}
const MEAL_TIME_MIN = 5 * 60;
const MEAL_TIME_MAX = 23 * 60 + 45;

const formatMealTime = (minutes: number) => {
  const total = Math.min(MEAL_TIME_MAX, Math.max(MEAL_TIME_MIN, minutes));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

/** The stored meal time nearest to a clock time picked on a wheel: a quarter hour within 05:00-23:45. */
export function mealTimeFromClock(hour: number, minute: number): string {
  return formatMealTime(Math.round((hour * 60 + minute) / 15) * 15);
}

/** The choices of the meal time wheel: hours 05 to 23, and quarter hours. */
export const MEAL_TIME_HOURS: readonly number[] = Array.from({ length: 19 }, (_, index) => index + 5);
export const MEAL_TIME_MINUTES: readonly number[] = [0, 15, 30, 45];

/** The hour and minute of a stored meal time, for the wheel. */
export function mealTimeParts(time: string) {
  const [hour, minute] = time.split(':').map(Number);
  return { hour, minute };
}

const mealTimeSchema = (type: MealReminderType) =>
  z.string().regex(MEAL_TIME_PATTERN).catch(DEFAULT_NOTIFICATION_PREFERENCES.mealHours[type]);

/** Drops day hours equal to the usual ones, and days left without any: they are no exception. */
export function pruneMealHoursByDay(byDay: MealHoursByDay, usual: NotificationPreferences['mealHours']) {
  const next: MealHoursByDay = {};
  for (const day of WEEKDAYS) {
    const kept: Partial<NotificationPreferences['mealHours']> = {};
    for (const type of MEAL_REMINDER_TYPES) {
      const time = byDay[day]?.[type];
      if (time && time !== usual[type]) kept[type] = time;
    }
    if (Object.keys(kept).length > 0) next[day] = kept;
  }
  return next;
}

// Each day and meal is read on its own, so one damaged hour never drops the others.
const dayMealTime = z.string().regex(MEAL_TIME_PATTERN).optional().catch(undefined);
const dayHoursSchema = z.object({ breakfast: dayMealTime, lunch: dayMealTime, dinner: dayMealTime, snack: dayMealTime }).optional().catch(undefined);
const mealHoursByDaySchema = z.object({
  1: dayHoursSchema, 2: dayHoursSchema, 3: dayHoursSchema, 4: dayHoursSchema,
  5: dayHoursSchema, 6: dayHoursSchema, 7: dayHoursSchema,
}).catch({});

const storedSchema = z.object({
  mealReminder: z.boolean().catch(DEFAULT_NOTIFICATION_PREFERENCES.mealReminder),
  mealHours: z.object({
    breakfast: mealTimeSchema('breakfast'),
    lunch: mealTimeSchema('lunch'),
    dinner: mealTimeSchema('dinner'),
    snack: mealTimeSchema('snack'),
  }).catch(DEFAULT_NOTIFICATION_PREFERENCES.mealHours),
  // Absent before per-day hours existed: every day then keeps the usual hours.
  mealHoursByDay: mealHoursByDaySchema,
  mealLead: z.enum(MEAL_LEADS).catch(DEFAULT_NOTIFICATION_PREFERENCES.mealLead),
  planningReminder: z.boolean().catch(DEFAULT_NOTIFICATION_PREFERENCES.planningReminder),
  planningDay: z.union(WEEKDAYS.map(day => z.literal(day))).catch(DEFAULT_NOTIFICATION_PREFERENCES.planningDay),
  planningTime: z.enum(REMINDER_TIMES).catch(DEFAULT_NOTIFICATION_PREFERENCES.planningTime),
}).transform(stored => ({ ...stored, mealHoursByDay: pruneMealHoursByDay(stored.mealHoursByDay, stored.mealHours) }))
  .catch(DEFAULT_NOTIFICATION_PREFERENCES);

export function readNotificationPreferences(raw: string | null): NotificationPreferences {
  if (!raw) return DEFAULT_NOTIFICATION_PREFERENCES;
  try { return storedSchema.parse(JSON.parse(raw)); } catch { return DEFAULT_NOTIFICATION_PREFERENCES; }
}

export function splitTime(value: string) {
  const [hour, minute] = value.split(':').map(Number);
  return { hour, minute };
}

export interface ReminderPlan {
  id: string;
  kind: 'planning';
  trigger: { type: 'weekly'; weekday: Weekday; hour: number; minute: number };
}

/** The recurring reminders that should exist for these preferences; everything else is cancelled. */
export function reminderPlan(prefs: NotificationPreferences): ReminderPlan[] {
  const plan: ReminderPlan[] = [];
  if (prefs.planningReminder) plan.push({ id: PLANNING_REMINDER_ID, kind: 'planning',
    trigger: { type: 'weekly', weekday: prefs.planningDay, ...splitTime(prefs.planningTime) } });
  return plan;
}
