import { api } from './mealieApi';
import { createRecipeFoodIndex } from './recipeFoodCounts';
import { onSessionCacheClear } from './sessionCache';

/** How many recipes use each food, for the whole app and the signed-in session. */
export const recipeFoodIndex = createRecipeFoodIndex(
  () => api.getRecipes({ perPage: -1 }).then(page => page.items.map(recipe => recipe.slug)),
  slug => api.getRecipe(slug),
);
onSessionCacheClear(() => recipeFoodIndex.clear());
