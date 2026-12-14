import type { RecipeCategory, RecipeSummary, PaginatedResponse } from '../types';
import type { RecipeQueryParams } from './mealieApi';
import type { MealDestination } from './mealPlanPresentation';

const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\s_-]+/g, '');
const destinations = new Map<string, MealDestination>([
  ['breakfast', 'breakfast'], ['petitdejeuner', 'breakfast'],
  ['lunch', 'lunch'], ['dejeuner', 'lunch'],
  ['dinner', 'dinner'], ['diner', 'dinner'],
  ['snack', 'snack'], ['collation', 'snack'],
]);
const extraCategories = new Set(['side', 'accompagnement', 'dessert', 'drink', 'boisson']);

/** Categories are authoritative; neither tags nor recipe names classify a meal. */
export function mealCategoryDestination(category: RecipeCategory): MealDestination | undefined {
  return destinations.get(normalize(category.name)) ?? destinations.get(normalize(category.slug));
}

export function isRecipeForMeal(recipe: Pick<RecipeSummary, 'recipeCategory'>, meal: MealDestination, allowExtras = false): boolean {
  // Snacks are optional, explicitly requested destinations with a free recipe choice.
  if (meal === 'snack') return true;
  if (recipe.recipeCategory.some(category => mealCategoryDestination(category) === meal)) return true;
  // Preserve explicitly chosen side/dessert/drink additions to lunch or dinner.
  // A main-meal category wins over these secondary course labels.
  return allowExtras && meal !== 'breakfast'
    && !recipe.recipeCategory.some(category => mealCategoryDestination(category))
    && recipe.recipeCategory.some(category => extraCategories.has(normalize(category.name)) || extraCategories.has(normalize(category.slug)));
}

/** Filter after reading every page, so early pages cannot hide eligible recipes. */
export async function collectMealRecipes(fetchPage: (params: RecipeQueryParams) => Promise<PaginatedResponse<RecipeSummary>>,
  meal: MealDestination | undefined, search = '', isCurrent: () => boolean = () => true, allowExtras = true): Promise<RecipeSummary[]> {
  const recipes = new Map<string, RecipeSummary>();
  for (let page = 1; isCurrent(); page++) {
    const result = await fetchPage({ page, perPage: 100, search: search.trim() || undefined });
    if (!isCurrent()) return [];
    for (const recipe of result.items) if (!meal || isRecipeForMeal(recipe, meal, allowExtras)) recipes.set(recipe.id, recipe);
    if (page >= result.total_pages) return [...recipes.values()];
  }
  return [];
}
