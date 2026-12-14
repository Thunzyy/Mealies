import { formatCivilDate } from './civilDate';
import { addCalendarDays } from './mealPlanCalendar';

/** Mealie has no recurring meal plan: a repeat is written as one explicit entry per day. */
export type RepeatFrequency = 'once' | 'daily' | 'days';
export type RepeatWeeks = 1 | 2 | 4;
export const REPEAT_WEEKS: readonly RepeatWeeks[] = [1, 2, 4];

export interface RepeatPlan {
  frequency: RepeatFrequency;
  /** JavaScript weekday numbers (Sunday = 0) used by `days`. */
  weekdays: number[];
  weeks: RepeatWeeks;
}

const civilDay = (date: string) => new Date(`${date}T12:00:00`);

export function defaultRepeat(start: string): RepeatPlan {
  return { frequency: 'once', weekdays: [civilDay(start).getDay()], weeks: 1 };
}

/** Civil dates to write, starting on `start` and covering whole weeks, inclusive. */
export function repeatDates(start: string, plan: RepeatPlan): string[] {
  if (plan.frequency === 'once') return [start];
  const first = civilDay(start);
  return Array.from({ length: plan.weeks * 7 }, (_, index) => addCalendarDays(first, index))
    .filter(day => plan.frequency === 'daily' || plan.weekdays.includes(day.getDay()))
    .map(formatCivilDate);
}
