import type { RecipeIngredient } from '../types';
import { formatIngredientPreview } from './ingredientFormatting';

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function recipePdfIngredients(ingredients: RecipeIngredient[]): string {
  return ingredients.map(ingredient => {
    const text = ingredient.display?.trim() ? ingredient.display : formatIngredientPreview(ingredient);
    const title = ingredient.title ? `<strong>${escapeHtml(ingredient.title)}</strong><br/>` : '';
    return `<li>${title}${escapeHtml(text)}</li>`;
  }).join('');
}
