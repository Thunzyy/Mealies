import { z } from 'zod';
import type { RecipeNutrition } from '../types';
import type { PlanningNutritionState } from './planningNutrition';
import { accountStorageKey } from './nutritionGoals';
import { addCalendarDays } from './mealPlanCalendar';
import { formatCivilDate } from './civilDate';

/**
 * Meals planned as a double portion by the random week. A Mealie plan entry has no servings
 * field, so the choice stays on this phone, per server and account, keyed by the entry's id.
 * Mealie's data is never changed to carry it.
 */
export type EntryPortions = 1 | 2;
export interface StoredPortions { portions: 2; date: string }
/** Entry id to its stored double portion. */
export interface PortionRecord { [entryId: string]: StoredPortions }
export type PlanPortions = Readonly<PortionRecord>;

/** Planning dates older than this are forgotten: they no longer change any total shown. */
const KEEP_DAYS = 60;

export const PLAN_PORTIONS_PREFIX = 'mealie_go.plan_portions.v1';
export const planPortionsKey = (serverUrl: string, userId: string) => accountStorageKey(PLAN_PORTIONS_PREFIX, serverUrl, userId);

const storedSchema = z.object({ portions: z.literal(2), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

/** A damaged entry is dropped on its own; anything unreadable is an empty record. */
export function readPlanPortions(raw: string | null): PortionRecord {
  if (!raw) return {};
  try {
    const parsed = z.record(z.string(), z.json()).parse(JSON.parse(raw));
    const result: PortionRecord = {};
    for (const [id, value] of Object.entries(parsed)) {
      const item = storedSchema.safeParse(value);
      if (item.success) result[id] = item.data;
    }
    return result;
  } catch { return {}; }
}

export const entryPortions = (stored: PlanPortions, entryId: number | string): EntryPortions => stored[String(entryId)]?.portions ?? 1;

/** One serving is the default and needs no record. */
export function withEntryPortions(stored: PlanPortions, entryId: number | string, date: string, portions: EntryPortions): PortionRecord {
  const next = { ...stored };
  if (portions === 2) next[String(entryId)] = { portions, date };
  else delete next[String(entryId)];
  return next;
}

export function prunePlanPortions(stored: PlanPortions, today = new Date()): PortionRecord {
  const oldest = formatCivilDate(addCalendarDays(today, -KEEP_DAYS));
  return Object.fromEntries(Object.entries(stored).filter(([, item]) => item.date >= oldest));
}

/** Each number Mealie holds (with or without its unit) multiplied; free text kept as written. */
export function scaledNutrition(nutrition: RecipeNutrition | undefined, portions: number): RecipeNutrition | undefined {
  if (!nutrition || portions === 1) return nutrition;
  const result: RecipeNutrition = { ...nutrition };
  for (const [key, text] of Object.entries(nutrition)) {
    const match = text ? /^(\s*)(\d+(?:([.,])\d+)?)(.*)$/s.exec(text) : null;
    if (!match) continue;
    const value = Math.round(Number(match[2].replace(',', '.')) * portions * 10) / 10;
    const written = match[3] === ',' ? String(value).replace('.', ',') : String(value);
    Object.assign(result, { [key]: `${match[1]}${written}${match[4]}` });
  }
  return result;
}

/** A planned entry's nutrition state for its stored portions: one serving is left untouched. */
export function portionedState(state: PlanningNutritionState, portions: number): PlanningNutritionState {
  return state.status === 'ready' && portions !== 1 ? { status: 'ready', nutrition: scaledNutrition(state.nutrition, portions) } : state;
}
