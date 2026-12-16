type EditorParams = { slug: string; name: string; autoParse?: boolean; generatePhoto?: boolean };
type NewRoute = { name: 'RecipeDetail'; params: { slug: string; name: string } } | { name: 'RecipeEdit'; params: EditorParams & { initialSave: true } };

/** After creating a recipe, the stack it leaves: the Add sheet gone, then the recipe's page with its
 * editor on top, as when an existing recipe is edited; Save returns to that page. */
export function routesAfterCreate<Route extends { key: string }>(routes: readonly Route[], addKey: string, editor: EditorParams): (Route | NewRoute)[] {
  return [
    ...routes.filter(route => route.key !== addKey),
    { name: 'RecipeDetail', params: { slug: editor.slug, name: editor.name } },
    { name: 'RecipeEdit', params: { ...editor, initialSave: true } },
  ];
}
