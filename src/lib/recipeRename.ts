type RouteLike = { key?: string; name: string; params?: object } | undefined;

type StackNavigation = {
  getState: () => { index: number; routes: readonly { key: string; name: string; params?: object }[] };
  dispatch: (action: { type: 'SET_PARAMS'; payload: { params: object }; source: string }) => void;
};

/**
 * Mealie regenerates a recipe's slug from its name when the recipe is saved,
 * so the detail screen underneath the editor must follow the new slug or its
 * next reload asks for a recipe that no longer exists (404 "No Entry Found").
 * Returns the params to merge into that detail route, or null when the
 * previous route is not the detail screen of the recipe that was edited.
 */
export function renamedRecipeDetailParams(previous: RouteLike, editedSlug: string, saved: { slug: string; name: string }) {
  if (previous?.name !== 'RecipeDetail' || !previous.params || !('slug' in previous.params)) return null;
  if (previous.params.slug !== editedSlug) return null;
  return { slug: saved.slug || editedSlug, name: saved.name };
}

/** Points the detail screen below the editor at the recipe Mealie saved. */
export function followSavedRecipe(navigation: StackNavigation, editedSlug: string, saved: { slug: string; name: string }) {
  const state = navigation.getState();
  const previous = state.routes[state.index - 1];
  const params = renamedRecipeDetailParams(previous, editedSlug, saved);
  // Same shape as CommonActions.setParams, targeted at the route below.
  if (previous && params) navigation.dispatch({ type: 'SET_PARAMS', payload: { params }, source: previous.key });
}
