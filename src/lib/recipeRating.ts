/** Mealie's rating reaches the minimum; without a minimum every recipe matches, without a rating none does. */
export function matchesMinRating(recipe: { rating?: number | null }, minRating: number | undefined): boolean {
  return !minRating || (recipe.rating ?? 0) >= minRating;
}
