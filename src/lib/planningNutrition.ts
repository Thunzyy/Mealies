import type { MealPlanEntry, RecipeNutrition, RecipeSummary } from '../types';
import { mealieNutritionFields } from './recipeNutrition';

/**
 * Planning shows Mealie's own per-serving values (#21): energy and the three macronutrients.
 * Nothing is estimated, rescaled by portions or written back to Mealie.
 */
export const PLANNING_KEYS = ['calories', 'proteinContent', 'carbohydrateContent', 'fatContent'] as const;
export type PlanningNutrientKey = typeof PLANNING_KEYS[number];
type PlanningField = Extract<typeof mealieNutritionFields[number], { key: PlanningNutrientKey }>;
const planningKeys: ReadonlySet<string> = new Set(PLANNING_KEYS);
const planningFields = mealieNutritionFields.filter((field): field is PlanningField => planningKeys.has(field.key));

export interface PlanningNutrient {
  key: PlanningNutrientKey;
  label: PlanningField['label'];
  unit: PlanningField['unit'];
  icon: PlanningField['icon'];
  /** The value as saved in Mealie. */
  text: string;
  /** Its number when the text is a bare number or carries this field's own unit; otherwise null. */
  amount: number | null;
}

const GRAMS = /^(?:g|gr|grams?|grammes?|gramos?|gramas?|gramm)$/i;
const UNIT_WORDS = {
  calories: /^(?:kcal|kcals|cal|calories?|kilocalories?)$/i,
  proteinContent: GRAMS,
  carbohydrateContent: GRAMS,
  fatContent: GRAMS,
} satisfies Record<PlanningNutrientKey, RegExp>;

/** "330", "330 kcal" or "12,5 g" give a number; anything else (kJ, mg, ranges, prose) stays text only. */
export function planningNutrientAmount(key: PlanningNutrientKey, text: string): number | null {
  const match = /^(\d+(?:[.,]\d+)?)\s*(\S.*)?$/.exec(text.trim());
  if (!match) return null;
  const unit = match[2]?.trim().replace(/\.$/, '');
  if (unit && !UNIT_WORDS[key].test(unit)) return null;
  const amount = Number(match[1].replace(',', '.'));
  return Number.isFinite(amount) ? amount : null;
}

export function planningNutrients(nutrition?: RecipeNutrition): PlanningNutrient[] {
  return planningFields.flatMap(({ key, label, unit, icon }) => {
    const text = nutrition?.[key]?.trim();
    return text ? [{ key, label, unit, icon, text, amount: planningNutrientAmount(key, text) }] : [];
  });
}

export type PlanningNutritionState =
  | { status: 'pending' }
  | { status: 'failed' }
  | { status: 'ready'; nutrition?: RecipeNutrition };

export interface NutrientTotal extends Omit<PlanningNutrient, 'text' | 'amount'> {
  amount: number;
  /** Planned dishes whose value is part of the sum. */
  counted: number;
  /** True only when every planned dish of the day contributes to this sum. */
  complete: boolean;
}

export interface DayNutritionTotal {
  entries: number;
  /** Dishes with all four values as numbers. */
  complete: number;
  partial: boolean;
  /** Nutrients with at least one contributing dish; a nutrient nobody declared is absent, never zero. */
  nutrients: NutrientTotal[];
}

/**
 * One serving of every planned dish of a day. A dish without values (a note, an empty recipe,
 * free text, a failed read) is never counted as zero: the total is then flagged partial.
 */
export function dayNutritionTotal(states: readonly PlanningNutritionState[], { minEntries = 2 }: { minEntries?: number } = {}): DayNutritionTotal | null {
  // One dish is its own total; with daily goals it is still compared with them.
  if (states.length < Math.max(1, minEntries) || states.some(state => state.status === 'pending')) return null;
  const perDish = states.map(state => state.status === 'ready' ? planningNutrients(state.nutrition) : []);
  const nutrients = planningFields.flatMap(({ key, label, unit, icon }) => {
    const amounts = perDish.flatMap(values => {
      const amount = values.find(value => value.key === key)?.amount;
      return amount == null ? [] : [amount];
    });
    if (!amounts.length) return [];
    return [{ key, label, unit, icon, amount: amounts.reduce((sum, amount) => sum + amount, 0),
      counted: amounts.length, complete: amounts.length === states.length }];
  });
  if (!nutrients.length) return null;
  const complete = perDish.filter(values => values.filter(value => value.amount != null).length === planningFields.length).length;
  return { entries: states.length, complete, partial: complete < states.length, nutrients };
}

/** Recipe nutrition per version: an edit on the server changes `updatedAt` and so the key. */
export function planningRecipeKey(recipe?: Pick<RecipeSummary, 'id' | 'updatedAt'>): string | undefined {
  return recipe ? `${recipe.id}@${recipe.updatedAt ?? ''}` : undefined;
}

export interface PlanningRecipeRef { key: string; id: string; slug: string }

export function planningRecipeRefs(entries: readonly MealPlanEntry[]): PlanningRecipeRef[] {
  const refs = new Map<string, PlanningRecipeRef>();
  for (const { recipe } of entries) {
    const key = planningRecipeKey(recipe);
    if (recipe && key && !refs.has(key)) refs.set(key, { key, id: recipe.id, slug: recipe.slug });
  }
  return [...refs.values()];
}

/** null: the recipe has no nutrition in Mealie. */
export type NutritionResult = RecipeNutrition | null | 'failed';

export function nutritionState(entry: MealPlanEntry, results: ReadonlyMap<string, NutritionResult>): PlanningNutritionState {
  const key = planningRecipeKey(entry.recipe);
  if (!key) return { status: 'ready' };
  const result = results.get(key);
  if (result === undefined) return { status: 'pending' };
  if (result === 'failed') return { status: 'failed' };
  return result ? { status: 'ready', nutrition: result } : { status: 'ready' };
}

/**
 * Reads full recipes (meal plan entries only carry a summary without nutrition). Each version is
 * read once, a few at a time; failures are retried on the next load, and nothing is published
 * after `close`.
 */
export function createNutritionLoader(
  fetchRecipe: (slug: string) => Promise<{ id: string; nutrition?: RecipeNutrition }>,
  publish: (key: string, result: NutritionResult) => void,
  concurrency = 4,
) {
  const settled = new Set<string>();
  const inFlight = new Set<string>();
  const queue: PlanningRecipeRef[] = [];
  let active = 0;
  let closed = false;

  const pump = () => {
    while (!closed && active < concurrency && queue.length) {
      const ref = queue.shift()!;
      active += 1;
      fetchRecipe(ref.slug).then(recipe => {
        // A slug that now names another recipe is not this entry's recipe.
        if (recipe.id !== ref.id) throw new Error('Recipe changed');
        settled.add(ref.key);
        if (!closed) publish(ref.key, recipe.nutrition ?? null);
      }).catch(() => {
        if (!closed) publish(ref.key, 'failed');
      }).finally(() => {
        active -= 1;
        inFlight.delete(ref.key);
        pump();
      });
    }
  };

  return {
    load(refs: readonly PlanningRecipeRef[]) {
      if (closed) return;
      for (const ref of refs) {
        if (settled.has(ref.key) || inFlight.has(ref.key)) continue;
        inFlight.add(ref.key);
        queue.push(ref);
      }
      pump();
    },
    close() {
      closed = true;
      queue.length = 0;
    },
  };
}
