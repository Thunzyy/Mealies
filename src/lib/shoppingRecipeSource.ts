import type { ShoppingListItem, ShoppingListRecipeRef } from '../types';

/** The recipes an item was added from, by their name on the list, once each and in Mealie's order.
 * A reference to a recipe no longer on the list is left out rather than guessed. */
export function itemRecipeNames(item: ShoppingListItem, listRecipes: readonly (Pick<ShoppingListRecipeRef, 'recipeId'> & { recipe: { name: string } })[] | undefined): string[] {
  const names = new Map((listRecipes ?? []).map(ref => [ref.recipeId, ref.recipe.name]));
  const found = (item.recipeReferences ?? []).flatMap(ref => {
    const name = names.get(ref.recipeId);
    return name ? [name] : [];
  });
  return [...new Set(found)];
}
