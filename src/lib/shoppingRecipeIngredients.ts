import type { RecipeIngredient } from '../types';

/** Change only the shopping copy. Freeform notes are content, not parsed amounts. */
export function ingredientsWithoutQuantities(ingredients: readonly RecipeIngredient[], depth = 0): RecipeIngredient[] {
  if (depth > 20) throw new Error('Too many nested recipes');
  return ingredients.map(ingredient => {
    const copy: RecipeIngredient = { ...ingredient, quantity: 0, unit: undefined, display: '' };
    if (ingredient.referencedRecipe) copy.referencedRecipe = {
      ...ingredient.referencedRecipe,
      recipeIngredient: ingredientsWithoutQuantities(ingredient.referencedRecipe.recipeIngredient, depth + 1),
    };
    return copy;
  });
}
