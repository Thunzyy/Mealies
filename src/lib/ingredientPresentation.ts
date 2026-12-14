import type { RecipeIngredient } from '../types';

export interface IngredientPresentation {
  name: string;
  amount?: string;
  note?: string;
}

/** Keep the already-scaled line authoritative; only split known structured fields. */
export function ingredientPresentation(
  ingredient: RecipeIngredient | undefined,
  displayLine: string,
): IngredientPresentation {
  const foodName = ingredient?.food?.name;
  if (!ingredient?.quantity || !foodName?.trim()) return { name: displayLine };

  const suffix = [foodName, ingredient.note ? `(${ingredient.note})` : ''].filter(Boolean).join(' ');
  const marker = ` ${suffix}`;
  if (!displayLine.endsWith(marker)) return { name: displayLine };

  const amount = displayLine.slice(0, -marker.length).trim();
  if (!amount) return { name: displayLine };
  const presentation: IngredientPresentation = { name: foodName, amount };
  if (ingredient.note) presentation.note = ingredient.note;
  return presentation;
}
