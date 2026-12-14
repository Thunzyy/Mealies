import type { Cookbook } from '../types';
import type { api } from './mealieApi';
import { getRecipeRevision } from './recipeChanges';
import { DEFAULT_SORT, sortQueryParams } from './recipeSort';
import { onSessionCacheClear, readSessionCache, writeSessionCache } from './sessionCache';

type Page = Awaited<ReturnType<typeof api.getRecipes>>;
type Library = { items: Cookbook[]; householdId: string };
const libraryKey = 'cookbooks:library';
const warming = new Map<string, { revision: number; request: Promise<Page> }>();
onSessionCacheClear(() => warming.clear());

export const cachedLibrary = () => readSessionCache<Library>(libraryKey);

export function rememberLibrary(items: Cookbook[], householdId: string) {
  const previous = cachedLibrary();
  if (previous) {
    const rules = new Map(items.map(book => [book.id, book.queryFilterString]));
    for (const book of previous.items) {
      if (!rules.has(book.id) || book.queryFilterString !== rules.get(book.id)) invalidateCookbookPage(book.id);
    }
  }
  writeSessionCache(libraryKey, { items, householdId });
}

export function invalidateCookbookPage(id: string) {
  warming.delete(id);
  writeSessionCache('cookbook-page:' + id, undefined);
}

export function pendingCookbookPage(id: string) {
  const active = warming.get(id);
  const revision = getRecipeRevision();
  if (active?.revision === revision) return active.request;
  // Bridge the interval between press-in and mount. useRecipes replaces this
  // entry with a regular page after consuming it, so refresh still reads Mealie.
  const page = readSessionCache<Page & { revision: number; warmedAt?: number }>('cookbook-page:' + id);
  if (page?.revision === revision && page.warmedAt && Date.now() - page.warmedAt < 15000) {
    return Promise.resolve(page);
  }
  return undefined;
}

// Only the unfiltered first page is reusable. A tap can join a speculative read.
export async function warmCookbookPage(id: string, fetch: typeof api.getRecipes) {
  const key = 'cookbook-page:' + id;
  const revision = getRecipeRevision();
  if (readSessionCache<{ revision: number }>(key)?.revision === revision || pendingCookbookPage(id)) return;
  const request = fetch({ cookbook: id, page: 1, perPage: 50, ...sortQueryParams(DEFAULT_SORT) });
  warming.set(id, { revision, request });
  try {
    const page = await request;
    if (warming.get(id)?.request === request && revision === getRecipeRevision()) {
      writeSessionCache(key, { ...page, revision, warmedAt: Date.now() });
    }
  } catch {
    // A speculative failure is retried when the book is opened.
  } finally {
    if (warming.get(id)?.request === request) warming.delete(id);
  }
}
