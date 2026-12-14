import { api } from './mealieApi';
import { collectMealRecipes } from './mealRecipeEligibility';
import type { MealDestination } from './mealPlanPresentation';

export const loadMealRecipes = (meal: MealDestination | undefined, search: string, isCurrent: () => boolean) =>
  collectMealRecipes(api.getRecipes, meal, search, isCurrent);

export async function drawMealRecipe(meal: MealDestination | undefined, isCurrent: () => boolean, excludeId?: string) {
  const eligible = await collectMealRecipes(api.getRecipes, meal, '', isCurrent, false);
  const recipes = excludeId ? eligible.filter(recipe => recipe.id !== excludeId) : eligible;
  return isCurrent() && recipes.length ? recipes[Math.floor(Math.random() * recipes.length)] : null;
}
