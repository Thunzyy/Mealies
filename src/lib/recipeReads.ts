import type { Recipe, RecipeSummary } from '../types';
import { getRecipeRevision } from './recipeChanges';
import { onSessionCacheClear } from './sessionCache';

type Entry = { recipe: Recipe; at: number; revision: number };

function remember<T>(map: Map<string, T>, key: string, value: T, limit: number) {
  map.delete(key);
  map.set(key, value);
  if (map.size > limit) map.delete(map.keys().next().value!);
}

/** Detail and Edit may share a recent full recipe. Explicit reads still contact the server. */
export function createRecipeReads(fetch: (slug: string) => Promise<Recipe>) {
  const full = new Map<string, Entry>();
  const ratings = new Map<string, number | null>();
  const previews = new Map<string, RecipeSummary>();
  const pending = new Map<string, { revision: number; read: Promise<Recipe> }>();
  let generation = 0;

  function clear() {
    generation++;
    pending.clear();
    full.clear();
    ratings.clear();
    previews.clear();
  }

  function read(slug: string) {
    const revision = getRecipeRevision();
    const existing = pending.get(slug);
    if (existing?.revision === revision) return existing.read;
    const request = fetch(slug).then(recipe => {
      if (pending.get(slug)?.read === request && revision === getRecipeRevision()) {
        remember(full, slug, { recipe, at: Date.now(), revision }, 60);
      }
      return recipe;
    }).finally(() => {
      if (pending.get(slug)?.read === request) pending.delete(slug);
    });
    pending.set(slug, { revision, read: request });
    return request;
  }

  function peek(slug: string) {
    const entry = full.get(slug);
    if (entry && entry.revision === getRecipeRevision() && Date.now() - entry.at < 60_000) return entry;
    return undefined;
  }

  function index<T>(request: Promise<T>, items: (result: T) => Iterable<RecipeSummary | null | undefined>) {
    const session = generation;
    const revision = getRecipeRevision();
    return request.then(result => {
      if (generation === session && getRecipeRevision() === revision) {
        for (const item of items(result)) {
          if (!item?.slug) continue;
          const cached = full.get(item.slug)?.recipe;
          if (cached && (cached.id !== item.id || (item.updatedAt && cached.updatedAt !== item.updatedAt))) full.delete(item.slug);
          remember(previews, item.slug, item, 300);
        }
      }
      return result;
    });
  }

  async function rating<T extends { rating?: number | null }>(id: string, request: Promise<T>) {
    const session = generation;
    const value = await request;
    if (session === generation) remember(ratings, id, value.rating || null, 60);
    return value;
  }

  return { read, peek, index, clear, rating, peekRating: (id: string) => ratings.get(id), preview: (slug: string) => previews.get(slug) };
}

export function sessionRecipeReads(fetch: (slug: string) => Promise<Recipe>) {
  const reads = createRecipeReads(fetch);
  onSessionCacheClear(reads.clear);
  return reads;
}
