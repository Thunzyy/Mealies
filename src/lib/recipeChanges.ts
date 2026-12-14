// Confirmed recipe writes made by this app, so the recipe list is read again only when
// something it shows may have changed (or after a while, for changes made elsewhere).
let revision = 0;

export function getRecipeRevision(): number { return revision; }

export function markRecipesChanged(): void { revision += 1; }

/** Recipe creation, edits, deletion, images, imports and ratings change what recipe lists show. */
export function isRecipeListWrite(path: string, method: string | undefined): boolean {
  if (!method || method.toUpperCase() === 'GET') return false;
  const route = path.split('?')[0];
  return route.startsWith('/api/recipes') || /^\/api\/users\/[^/]+\/ratings\//.test(route);
}
