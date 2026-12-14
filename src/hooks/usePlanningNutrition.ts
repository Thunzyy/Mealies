import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/mealieApi';
import { createNutritionLoader, nutritionState, planningRecipeRefs, type NutritionResult } from '../lib/planningNutrition';
import type { MealPlanEntry } from '../types';

type Loader = ReturnType<typeof createNutritionLoader>;

/**
 * Mealie's per-serving nutrition for the planned recipes, read only while `enabled` (expanded view).
 * Meal plan entries carry a recipe summary without nutrition, so each recipe version is read once
 * for this mounted screen. Read-only: nothing is ever written to Mealie.
 */
export function usePlanningNutrition(entries: MealPlanEntry[], enabled: boolean) {
  const [results, setResults] = useState<ReadonlyMap<string, NutritionResult>>(() => new Map());
  const loader = useRef<Loader | null>(null);

  useEffect(() => {
    const current = createNutritionLoader(slug => api.getRecipe(slug),
      (key, result) => setResults(previous => new Map(previous).set(key, result)));
    loader.current = current;
    return () => {
      current.close();
      if (loader.current === current) loader.current = null;
    };
  }, []);

  useEffect(() => {
    if (enabled) loader.current?.load(planningRecipeRefs(entries));
  }, [entries, enabled]);

  return useCallback((entry: MealPlanEntry) => nutritionState(entry, results), [results]);
}
