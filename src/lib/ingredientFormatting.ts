import type { RecipeIngredient } from '../types';

import { formatQuantity, usesFractions } from './quantityFormat';

function formatQty(qty: number, unitLabel?: string): string {
  return formatQuantity(qty, { fractions: usesFractions(unitLabel) });
}

/** Shared by parsing, editing and PDF export; a missing amount is not missing food. */
export function formatIngredientPreview(ing: RecipeIngredient): string {
  if (!ing.food && !ing.unit) {
    const original = [ing.display, ing.originalText].find(value => value?.trim());
    if (original) return original;
  }
  if (ing.disableAmount || !ing.quantity) {
    const freeform = [ing.display, ing.originalText].find(value => value?.trim());
    if (freeform) return freeform;
    if (!ing.food && !ing.unit) return ing.note ?? '';
    return [
      ing.unit?.abbreviation || ing.unit?.name || '',
      ing.food?.name ?? '',
      ing.note ? (ing.food ? `(${ing.note})` : ing.note) : '',
    ].filter(Boolean).join(' ');
  }
  return [
    formatQty(ing.quantity, ing.unit?.abbreviation || ing.unit?.name),
    ing.unit?.abbreviation || ing.unit?.name || '',
    ing.food?.name ?? '',
    ing.note ? (ing.food ? `(${ing.note})` : ing.note) : '',
  ].filter(Boolean).join(' ');
}
