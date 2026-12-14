import type { MealPlanEntry } from '../types';

// Mealie also accepts course types, but these are the destinations in our plan.
export const MAIN_MEAL_TYPES = ['breakfast', 'lunch', 'dinner'] as const;
export const MEAL_DESTINATIONS = [...MAIN_MEAL_TYPES, 'snack'] as const;
export type MealDestination = typeof MEAL_DESTINATIONS[number];

export function isUnassignedMeal(entry: MealPlanEntry): boolean {
  return entry.entryType === 'side' || entry.entryType === 'drink' || entry.entryType === 'dessert';
}

/** Moving a legacy course changes its destination without rewriting its content. */
export function mealPlanMovePayload(entry: MealPlanEntry, destination: MealDestination): Omit<MealPlanEntry, 'recipe'> {
  const { recipe: _recipe, ...payload } = entry;
  return { ...payload, entryType: destination };
}
