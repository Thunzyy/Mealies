import type { MealPlanEntry } from '../types';
import { formatCivilDate } from './civilDate';
import { dayNutritionTotal, nutritionState, planningNutrients, type NutritionResult, type PlanningNutritionState } from './planningNutrition';
import { entryPortions, portionedState, type PlanPortions } from './planPortions';

/**
 * Home-screen widgets (next meal, today's meals, calories left to plan). Widgets cannot reach
 * Mealie or run i18n, so the app prepares a timeline of ready-to-show snapshots here: one entry
 * now, one each time the next meal changes, one at midnight and a final "refresh" state once the
 * data read (today and tomorrow) runs out. Calories left = daily goal − every dish planned today;
 * nothing is assumed eaten, and a dish without kcal makes the remainder an upper bound.
 */

export interface WidgetMeal {
  label: string;
  /** The meal's hour on that day; null for snacks and courses without one. */
  time: string | null;
  dishes: string;
  /** Total of the meal when every dish declares it, otherwise null. */
  kcal: string | null;
  next: boolean;
}

export interface WidgetNextMeal {
  label: string;
  /** Its hour, prefixed with the day when it is tomorrow's. */
  when: string;
  dishes: string;
  kcal: string | null;
}

export interface WidgetCalories {
  goal: number;
  planned: number;
  /** Planned / goal, capped at 1. */
  progress: number;
  over: boolean;
  remainingText: string;
  plannedText: string;
  /** Dishes left out of the sum, or null when every dish counts. */
  missingText: string | null;
}

export interface HomeWidgetProps {
  state: 'ready' | 'stale' | 'signedOut';
  dayTitle: string;
  nextHeading: string;
  caloriesHeading: string;
  next: WidgetNextMeal | null;
  /** Every meal of the day (large layouts) and what does not fit. */
  meals: WidgetMeal[];
  more: string | null;
  /** Three rows from the next meal on (medium layouts) and what does not fit. */
  shortMeals: WidgetMeal[];
  shortMore: string | null;
  emptyText: string;
  calories: WidgetCalories | null;
  noGoalText: string;
}

export interface HomeWidgetCopy {
  today: string;
  tomorrow: string;
  nextHeading: string;
  caloriesHeading: string;
  nothingPlanned: string;
  refresh: string;
  signedOut: string;
  noGoal: string;
  mealType: (type: string) => string;
  /** "19:30" → the device's clock format. */
  time: (hhmm: string) => string;
  number: (value: number) => string;
  kcal: (amount: string) => string;
  left: (amount: string) => string;
  atMostLeft: (amount: string) => string;
  over: (amount: string) => string;
  planned: (planned: string, goal: string) => string;
  missing: (count: number) => string;
  more: (count: number) => string;
  tomorrowAt: (time: string) => string;
}

export type MealHours = { breakfast: string; lunch: string; dinner: string };

export interface HomeWidgetInput {
  now: Date;
  /** Meal plan entries of today and tomorrow; other days are ignored. */
  entries: readonly MealPlanEntry[];
  /** Meal hours of a civil date (`YYYY-MM-DD`). */
  hours: (date: string) => MealHours;
  /** Mealie nutrition per recipe version; an absent recipe counts as unknown. */
  nutrition: ReadonlyMap<string, NutritionResult>;
  kcalGoal: number | null;
  /** Meals planned as double portions on this phone; one serving when absent. */
  portions?: PlanPortions;
  copy: HomeWidgetCopy;
}

export interface HomeWidgetEntry { date: Date; props: HomeWidgetProps }

const ORDER = ['breakfast', 'lunch', 'dinner', 'snack', 'side', 'dessert', 'drink'];
/** A meal stays "next" for this long after its hour: it is being eaten. */
const MEAL_GRACE_MS = 60 * 60 * 1000;
const SHORT_ROWS = 3;
const LONG_ROWS = 6;

interface MealGroup {
  type: string;
  entries: MealPlanEntry[];
  time: string | null;
  /** When it stops being the next meal; null for meals without an hour. */
  endsAt: number | null;
}

interface Day { date: string; start: Date; groups: MealGroup[]; entries: MealPlanEntry[] }

function dayStart(base: Date, offset: number): Date {
  // Noon keeps the calendar day across a DST change, then back to local midnight.
  const day = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset, 12);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate());
}

function atTime(day: Date, hhmm: string): number {
  const [hour, minute] = hhmm.split(':').map(Number);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute).getTime();
}

function buildDay(start: Date, entries: readonly MealPlanEntry[], hours: HomeWidgetInput['hours']): Day {
  const date = formatCivilDate(start);
  const own = entries.filter(entry => entry.date === date);
  const mealHours = hours(date);
  const groups = ORDER.flatMap(type => {
    const members = own.filter(entry => entry.entryType === type);
    if (!members.length) return [];
    const time = mealHour(type, mealHours);
    return [{ type, entries: members, time, endsAt: time ? atTime(start, time) + MEAL_GRACE_MS : null }];
  });
  return { date, start, groups, entries: own };
}

/** Only the three main meals have an hour; snacks and courses have none. */
function mealHour(type: string, hours: MealHours): string | null {
  if (type === 'breakfast') return hours.breakfast;
  if (type === 'lunch') return hours.lunch;
  if (type === 'dinner') return hours.dinner;
  return null;
}

function dishName(entry: MealPlanEntry, copy: HomeWidgetCopy): string {
  return entry.recipe?.name?.trim() || entry.title?.trim() || entry.text?.trim().split('\n')[0] || copy.mealType(entry.entryType);
}

function stateOf(entry: MealPlanEntry, input: Pick<HomeWidgetInput, 'nutrition' | 'portions'>): PlanningNutritionState {
  const state = nutritionState(entry, input.nutrition);
  // A recipe not read (offline, failure) is unknown, never zero.
  return state.status === 'pending' ? { status: 'failed' } : portionedState(state, entryPortions(input.portions ?? {}, entry.id));
}

function entryKcal(entry: MealPlanEntry, input: HomeWidgetInput): number | null {
  const state = stateOf(entry, input);
  if (state.status !== 'ready') return null;
  return planningNutrients(state.nutrition).find(value => value.key === 'calories')?.amount ?? null;
}

function groupKcal(group: MealGroup, input: HomeWidgetInput): string | null {
  let total = 0;
  for (const entry of group.entries) {
    const amount = entryKcal(entry, input);
    if (amount === null) return null;
    total += amount;
  }
  return input.copy.kcal(input.copy.number(total));
}

function calories(day: Day, input: HomeWidgetInput): WidgetCalories | null {
  const goal = input.kcalGoal;
  if (goal == null || !(goal > 0)) return null;
  const { copy } = input;
  const states = day.entries.map(entry => stateOf(entry, input));
  const total = states.length ? dayNutritionTotal(states, { minEntries: 1 }) : null;
  const sum = total?.nutrients.find(nutrient => nutrient.key === 'calories');
  const planned = sum?.amount ?? 0;
  const missing = states.length - (sum?.counted ?? 0);
  const remaining = goal - planned;
  const over = remaining < 0;
  const amount = copy.number(Math.abs(remaining));
  return {
    goal,
    planned,
    progress: Math.min(1, Math.max(0, planned / goal)),
    over,
    // A partial sum is a lower bound: it can prove an excess, never what is left exactly.
    remainingText: over ? copy.over(amount) : missing ? copy.atMostLeft(amount) : copy.left(amount),
    plannedText: copy.planned(copy.number(planned), copy.number(goal)),
    missingText: missing ? copy.missing(missing) : null,
  };
}

function nextMeal(days: readonly Day[], dayIndex: number, at: number): { day: number; group: MealGroup; time: string } | null {
  for (let index = dayIndex; index < days.length; index += 1) {
    for (const group of days[index].groups) {
      if (group.time !== null && group.endsAt !== null && group.endsAt > at) return { day: index, group, time: group.time };
    }
  }
  return null;
}

function emptyProps(copy: HomeWidgetCopy, state: HomeWidgetProps['state'], emptyText: string): HomeWidgetProps {
  return {
    state, dayTitle: copy.today, nextHeading: copy.nextHeading, caloriesHeading: copy.caloriesHeading,
    next: null, meals: [], more: null, shortMeals: [], shortMore: null, emptyText, calories: null, noGoalText: copy.noGoal,
  };
}

function window<T>(items: readonly T[], from: number, size: number): T[] {
  const start = Math.max(0, Math.min(from, items.length - size));
  return items.slice(start, start + size);
}

function props(days: readonly Day[], dayIndex: number, at: number, input: HomeWidgetInput): HomeWidgetProps {
  const { copy } = input;
  const day = days[dayIndex];
  // From the first day: a late meal stays next past midnight until an hour after its time.
  const found = nextMeal(days, 0, at);
  const next = found ? {
    label: copy.mealType(found.group.type),
    when: found.day > dayIndex ? copy.tomorrowAt(copy.time(found.time)) : copy.time(found.time),
    dishes: found.group.entries.map(entry => dishName(entry, copy)).join(' · '),
    kcal: groupKcal(found.group, input),
  } : null;
  const meals = day.groups.map(group => ({
    label: copy.mealType(group.type),
    time: group.time ? copy.time(group.time) : null,
    dishes: group.entries.map(entry => dishName(entry, copy)).join(' · '),
    kcal: groupKcal(group, input),
    next: found?.day === dayIndex && found.group === group,
  }));
  const nextIndex = meals.findIndex(meal => meal.next);
  const shortMeals = window(meals, nextIndex < 0 ? 0 : nextIndex, SHORT_ROWS);
  const overflow = (shown: number) => (meals.length > shown ? copy.more(meals.length - shown) : null);
  return {
    ...emptyProps(copy, 'ready', copy.nothingPlanned),
    next,
    meals: meals.slice(0, LONG_ROWS),
    more: overflow(Math.min(meals.length, LONG_ROWS)),
    shortMeals,
    shortMore: overflow(shortMeals.length),
    calories: calories(day, input),
  };
}

export function homeWidgetTimeline(input: HomeWidgetInput): HomeWidgetEntry[] {
  const now = input.now.getTime();
  const days = [0, 1].map(offset => buildDay(dayStart(input.now, offset), input.entries, input.hours));
  const end = dayStart(input.now, 2).getTime();
  const dayAt = (time: number) => (time >= days[1].start.getTime() ? 1 : 0);
  const changes = new Set<number>([now, days[1].start.getTime()]);
  for (const day of days) for (const group of day.groups) if (group.endsAt !== null && group.endsAt > now && group.endsAt < end) changes.add(group.endsAt);
  const timeline = [...changes].sort((a, b) => a - b)
    .map(time => ({ date: new Date(time), props: props(days, dayAt(time), time, input) }));
  timeline.push({ date: new Date(end), props: emptyProps(input.copy, 'stale', input.copy.refresh) });
  return timeline;
}

export function signedOutWidgetProps(copy: HomeWidgetCopy): HomeWidgetProps {
  return emptyProps(copy, 'signedOut', copy.signedOut);
}

/** Shown before the app's first sync (WidgetKit placeholder and gallery). */
export function placeholderWidgetProps(copy: HomeWidgetCopy): HomeWidgetProps {
  return emptyProps(copy, 'stale', copy.refresh);
}

/**
 * The same props without null fields. WidgetKit timelines are kept in App Group UserDefaults,
 * which refuses NSNull (a native exception, not a JS error); the layouts read an absent field
 * like null.
 */
export function withoutNulls(props: HomeWidgetProps): HomeWidgetProps {
  return JSON.parse(JSON.stringify(props, (_key, value) => (value === null ? undefined : value)));
}
