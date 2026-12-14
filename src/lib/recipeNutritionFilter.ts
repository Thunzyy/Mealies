import type { RecipeNutrition, RecipeSummary } from '../types';
import { planningNutrientAmount, type PlanningNutrientKey } from './planningNutrition';

/**
 * Recipe filters on Mealie's own per-serving nutrition (#21): energy at most, protein at least,
 * carbohydrates and fat at most. Mealie stores these values as text and its recipe list does not
 * return them, so they are read from each recipe and compared on the device. Nothing is estimated:
 * a recipe without a readable value for a filtered nutrient does not match, like an unknown time.
 */
export const NUTRITION_FILTERS = [
  { key: 'maxCalories', field: 'calories', bound: 'max', unit: 'kcal', icon: 'flame', label: 'calories', options: [300, 500, 700, 900] },
  { key: 'minProtein', field: 'proteinContent', bound: 'min', unit: 'g', icon: 'drumstick', label: 'protein', options: [10, 20, 30, 40] },
  { key: 'maxCarbs', field: 'carbohydrateContent', bound: 'max', unit: 'g', icon: 'wheat', label: 'carbs', options: [20, 40, 60, 80] },
  { key: 'maxFat', field: 'fatContent', bound: 'max', unit: 'g', icon: 'droplet', label: 'fat', options: [10, 20, 30, 40] },
] as const satisfies readonly {
  key: string; field: PlanningNutrientKey; bound: 'min' | 'max'; unit: 'kcal' | 'g';
  icon: 'flame' | 'drumstick' | 'wheat' | 'droplet'; label: string; options: readonly number[];
}[];

export type NutritionFilter = typeof NUTRITION_FILTERS[number];
export type NutritionFilterKey = NutritionFilter['key'];
export type NutritionFilterValues = Partial<Record<NutritionFilterKey, number>>;

export const NUTRITION_FILTER_KEYS: readonly NutritionFilterKey[] = NUTRITION_FILTERS.map(filter => filter.key);

export function nutritionFilterCount(filters: NutritionFilterValues): number {
  return NUTRITION_FILTER_KEYS.filter(key => filters[key] != null).length;
}

export function hasNutritionFilters(filters: NutritionFilterValues): boolean {
  return nutritionFilterCount(filters) > 0;
}

/** Whether Mealie's per-serving values satisfy every active nutrition limit. */
export function matchesNutritionFilters(nutrition: RecipeNutrition | null | undefined, filters: NutritionFilterValues): boolean {
  return NUTRITION_FILTERS.every(filter => {
    const limit = filters[filter.key];
    if (limit == null) return true;
    const text = nutrition?.[filter.field]?.trim();
    const amount = text ? planningNutrientAmount(filter.field, text) : null;
    if (amount == null) return false;
    return filter.bound === 'max' ? amount <= limit : amount >= limit;
  });
}

type NutritionSource = Pick<RecipeSummary, 'id' | 'slug' | 'updatedAt'>;

/**
 * Reads the nutrition of listed recipes, a few at a time, once per recipe version (an edit in
 * Mealie changes `updatedAt` and is read again). A failed read is not remembered and makes the
 * filtering fail, so the list reports an error instead of silently dropping recipes.
 */
export function createNutritionIndex(fetchRecipe: (slug: string) => Promise<{ id: string; nutrition?: RecipeNutrition }>, concurrency = 6) {
  const cache = new Map<string, RecipeNutrition | null>();
  const keyOf = (recipe: NutritionSource) => `${recipe.id}@${recipe.updatedAt ?? ''}`;

  const load = async (recipes: readonly NutritionSource[]) => {
    const missing = recipes.filter(recipe => !cache.has(keyOf(recipe)));
    let next = 0;
    let failed = false;
    const worker = async () => {
      while (next < missing.length) {
        const recipe = missing[next++];
        try {
          const full = await fetchRecipe(recipe.slug);
          // A slug that now names another recipe is not this recipe.
          if (full.id !== recipe.id) throw new Error('Recipe changed');
          cache.set(keyOf(recipe), full.nutrition ?? null);
        } catch {
          failed = true;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, missing.length) }, worker));
    if (failed) throw new Error('Nutrition unavailable');
  };

  // Single reads for recipe cards share the cache and the request limit of the filter reads.
  const pending = new Map<string, Promise<RecipeNutrition | null>>();
  let active = 0;
  const waiting: (() => void)[] = [];
  const readOne = async (recipe: NutritionSource): Promise<RecipeNutrition | null> => {
    if (active >= concurrency) await new Promise<void>(resolve => waiting.push(resolve));
    active++;
    try {
      const full = await fetchRecipe(recipe.slug);
      if (full.id !== recipe.id) throw new Error('Recipe changed');
      const value = full.nutrition ?? null;
      cache.set(keyOf(recipe), value);
      return value;
    } finally {
      active--;
      waiting.shift()?.();
    }
  };

  return {
    /** Nutrition already read for this recipe version: undefined when not read yet, null when Mealie has none. */
    peek(recipe: NutritionSource): RecipeNutrition | null | undefined {
      return cache.get(keyOf(recipe));
    },
    /** Reads one recipe's nutrition once per version; concurrent callers share the request. A failure is not cached. */
    read(recipe: NutritionSource): Promise<RecipeNutrition | null> {
      const key = keyOf(recipe);
      if (cache.has(key)) return Promise.resolve(cache.get(key) ?? null);
      const existing = pending.get(key);
      if (existing) return existing;
      const request = readOne(recipe).finally(() => pending.delete(key));
      pending.set(key, request);
      return request;
    },
    /** The recipes whose per-serving values satisfy the active limits; every recipe when none is set. */
    async filter<T extends NutritionSource>(recipes: readonly T[], filters: NutritionFilterValues): Promise<T[]> {
      if (!hasNutritionFilters(filters)) return [...recipes];
      await load(recipes);
      return recipes.filter(recipe => matchesNutritionFilters(cache.get(keyOf(recipe)), filters));
    },
  };
}
