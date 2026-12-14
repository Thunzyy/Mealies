// Slot logic after Norish (https://github.com/norish-recipes/norish),
// packages/shared-react/src/calendar/todays-meals.ts, licensed under the GNU AGPL-3.0.
import type { MealPlanEntry } from '../types';

/** Today's slots in the order of the day; each always has its card. */
export const TODAY_SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;

export interface TodaySlot { type: string; entries: MealPlanEntry[] }

/** The meal that comes next at this hour: fixed meal hours, as in Norish. */
export function nextMealSlot(hour: number): string {
  if (hour < 10) return 'breakfast';
  if (hour < 14) return 'lunch';
  return 'dinner';
}

/** Today's four slots with what Mealie has planned in each, then any older entry types (side, dessert, drink) that hold something. */
export function todaySlots(entries: MealPlanEntry[]): TodaySlot[] {
  const byType = new Map<string, MealPlanEntry[]>();
  for (const entry of entries) byType.set(entry.entryType, [...byType.get(entry.entryType) ?? [], entry]);
  const fixed: readonly string[] = TODAY_SLOTS;
  const others = [...byType.keys()].filter(type => !fixed.includes(type));
  return [...TODAY_SLOTS, ...others].map(type => ({ type, entries: byType.get(type) ?? [] }));
}

/** Where the row opens: the next meal's card at this hour (or the first card). */
export function openingIndex(slots: TodaySlot[], hour: number): number {
  const index = slots.findIndex(slot => slot.type === nextMealSlot(hour));
  return Math.max(index, 0);
}
