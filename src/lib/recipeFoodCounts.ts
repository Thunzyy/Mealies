import { shoppingProductNameKey } from './shoppingProductUsage';

/** A Mealie food and the number of recipes that use it. */
export interface FoodUse { name: string; count: number }
export type FoodUses = ReadonlyMap<string, FoodUse>;
type CountedRecipe = { recipeIngredient: readonly { food?: { name?: string | null } | null }[] };

/** One count per recipe for each linked Mealie food, keyed like the shopping articles. Free-text lines are not foods. */
export function countRecipeFoods(recipes: readonly CountedRecipe[]): Map<string, FoodUse> {
  const counts = new Map<string, FoodUse>();
  for (const recipe of recipes) {
    const seen = new Set<string>();
    for (const ingredient of recipe.recipeIngredient) {
      const name = ingredient.food?.name?.trim();
      if (!name) continue;
      const key = shoppingProductNameKey(name);
      if (seen.has(key)) continue;
      seen.add(key);
      const previous = counts.get(key);
      counts.set(key, { name: previous?.name ?? name, count: (previous?.count ?? 0) + 1 });
    }
  }
  return counts;
}

/**
 * Reads every recipe once per signed-in scope (Mealie has no per-food recipe count) and keeps the
 * counts in memory for the session. A recipe that cannot be read is left out; a failed list is retried
 * on the next load. Nothing is written anywhere.
 */
export function createRecipeFoodIndex(listSlugs: () => Promise<string[]>, fetchRecipe: (slug: string) => Promise<CountedRecipe>, concurrency = 4) {
  const loads = new Map<string, Promise<FoodUses>>();
  const read = async (): Promise<FoodUses> => {
    const queue = [...await listSlugs()];
    const recipes: CountedRecipe[] = [];
    const worker = async () => {
      for (let slug = queue.shift(); slug !== undefined; slug = queue.shift()) {
        try { recipes.push(await fetchRecipe(slug)); } catch { /* left out of the counts */ }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, queue.length)) }, worker));
    return countRecipeFoods(recipes);
  };
  return {
    load(scope: string): Promise<FoodUses> {
      const known = loads.get(scope);
      if (known) return known;
      const pending = read();
      loads.set(scope, pending);
      pending.catch(() => { if (loads.get(scope) === pending) loads.delete(scope); });
      return pending;
    },
    clear() { loads.clear(); },
  };
}
