import { api } from './mealieApi';
import { createNutritionIndex } from './recipeNutritionFilter';
import { onSessionCacheClear } from './sessionCache';

function createSessionIndex(): ReturnType<typeof createNutritionIndex> {
  const index = createNutritionIndex(async slug => {
    // A queued request may get its slot after sign-out.
    if (index !== current) throw new Error('Session changed');
    const recipe = await api.getRecipe(slug);
    if (index !== current) throw new Error('Session changed');
    return recipe;
  });
  return index;
}

let current = createSessionIndex();
onSessionCacheClear(() => { current = createSessionIndex(); });

/** Lists and cards share one index for the current session. */
export const recipeNutritionIndex: ReturnType<typeof createNutritionIndex> = {
  peek: recipe => current.peek(recipe),
  read: recipe => current.read(recipe),
  filter: (recipes, filters) => current.filter(recipes, filters),
};
