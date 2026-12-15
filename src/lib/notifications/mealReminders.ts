import { formatCivilDate, type CivilDateRange } from '../civilDate';
import { estimateTotalMinutes } from '../timeEstimate';
import type { MealPlanEntry } from '../../types';
import { mealHourFor, weekdayOfDate } from './mealHours';
import {
  MEAL_REMINDER_PREFIX, MEAL_REMINDER_TYPES, splitTime,
  type MealLead, type MealReminderType, type NotificationPreferences,
} from './preferences';

const EARLY_MINUTES = 15;
const WINDOW_DAYS = 7;

export interface MealReminder {
  id: string;
  fireAt: Date;
  entryType: MealReminderType;
  mealTime: string;
  names: string[];
  photo?: { id: string; version: string };
  minutes: number | null;
  /** Effective lead: `early` when `recipe` was chosen but no duration is known. */
  lead: MealLead;
}

export interface ReminderText { title: string; body: string }

type Translate = (key: string, values?: Record<string, string | number>) => string;

function reminderType(entryType: string): MealReminderType | undefined {
  // The snack hour is for planning. Keep existing notification subscriptions unchanged.
  if (entryType === 'snack') return undefined;
  return MEAL_REMINDER_TYPES.find(type => type === entryType);
}

function entryName(entry: MealPlanEntry): string | undefined {
  const name = entry.recipe?.name.trim() || entry.title?.trim();
  return name || undefined;
}

function localMeal(date: string, time: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  const { hour, minute } = splitTime(time);
  return new Date(year, month - 1, day, hour, minute);
}

/** One reminder per planned breakfast, lunch or dinner that still lies ahead. */
export function mealReminderSchedule(entries: MealPlanEntry[], prefs: NotificationPreferences, now: Date): MealReminder[] {
  const groups = new Map<string, { date: string; type: MealReminderType; entries: MealPlanEntry[] }>();
  for (const entry of entries) {
    const type = reminderType(entry.entryType);
    if (!type) continue;
    const key = `${entry.date}.${type}`;
    const group = groups.get(key) ?? { date: entry.date, type, entries: [] };
    group.entries.push(entry);
    groups.set(key, group);
  }
  const reminders: MealReminder[] = [];
  for (const [key, group] of groups) {
    const mealTime = mealHourFor(prefs, group.type, weekdayOfDate(group.date));
    const durations = group.entries.flatMap(entry => {
      const minutes = entry.recipe ? estimateTotalMinutes(entry.recipe) : null;
      return minutes == null || minutes <= 0 ? [] : [minutes];
    });
    const minutes = durations.length > 0 ? Math.max(...durations) : null;
    const lead: MealLead = prefs.mealLead === 'recipe' && minutes == null ? 'early' : prefs.mealLead;
    const leadMinutes = lead === 'recipe' ? minutes ?? EARLY_MINUTES : lead === 'early' ? EARLY_MINUTES : 0;
    const meal = localMeal(group.date, mealTime);
    const fireAt = new Date(meal.getTime() - leadMinutes * 60_000);
    if (Number.isNaN(fireAt.getTime()) || fireAt.getTime() <= now.getTime()) continue;
    const names = group.entries.flatMap(entry => {
      const name = entryName(entry);
      return name ? [name] : [];
    });
    const recipe = group.entries.find(entry => entry.recipe?.image)?.recipe;
    const photo = recipe?.image ? { id: recipe.id, version: recipe.image } : undefined;
    reminders.push({ photo, id: `${MEAL_REMINDER_PREFIX}${key}`, fireAt, entryType: group.type, mealTime, names, minutes, lead });
  }
  return reminders.sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime());
}

export function mealReminderText(reminder: MealReminder, t: Translate): ReminderText {
  const meal = t(`mealPlan.mealTypes.${reminder.entryType}`);
  const names = reminder.names.length > 0 ? reminder.names.join(', ') : meal;
  const title = t('appNotifications.mealAt', { meal, time: reminder.mealTime });
  if (reminder.lead === 'recipe') {
    return { title, body: t('appNotifications.mealBodyRecipe', { names, minutes: reminder.minutes ?? 0 }) };
  }
  return { title, body: t(reminder.lead === 'early' ? 'appNotifications.mealBodySoon' : 'appNotifications.mealBodyNow', { names }) };
}

/** Today through today + 6 days, as civil dates in the device calendar. */
export function reminderRange(now: Date): CivilDateRange {
  // Noon avoids a midnight DST transition while setDate retains calendar days.
  const start = new Date(now);
  start.setHours(12, 0, 0, 0);
  const end = new Date(start);
  end.setDate(start.getDate() + WINDOW_DAYS - 1);
  return { start: formatCivilDate(start), end: formatCivilDate(end) };
}
