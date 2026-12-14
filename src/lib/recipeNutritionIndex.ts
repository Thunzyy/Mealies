import { api } from './mealieApi';
import { createNutritionIndex } from './recipeNutritionFilter';

/** One nutrition index for the whole app, so every recipe list shares what it already read. */
export const recipeNutritionIndex = createNutritionIndex(slug => api.getRecipe(slug));
