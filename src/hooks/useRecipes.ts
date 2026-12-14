import { readSessionCache, writeSessionCache } from '../lib/sessionCache';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/mealieApi';
import { pendingCookbookPage } from '../lib/cookbookCache';
import { getRecipeRevision } from '../lib/recipeChanges';
import { matchesTimeFilters } from '../lib/timeEstimate';
import { matchesMinRating } from '../lib/recipeRating';
import { hasNutritionFilters, NUTRITION_FILTER_KEYS, nutritionFilterCount, type NutritionFilterKey, type NutritionFilterValues } from '../lib/recipeNutritionFilter';
import { recipeNutritionIndex } from '../lib/recipeNutritionIndex';
import {
  applyClientSideSort, DEFAULT_SORT, isClientSideSort, sortQueryParams,
} from '../lib/recipeSort';
import type { RecipeSort } from '../lib/recipeSort';
import { useFavorites } from '../context/FavoritesContext';
import type { RecipeSummary } from '../types';

export interface RecipeFilters extends NutritionFilterValues {
  tags: string[];       // slugs
  categories: string[]; // slugs
  tools: string[];      // slugs
  foods: string[];      // UUIDs (foods have no slug)
  // Mealie has no server-side time filter (prep/cook time are freeform text,
  // not a queryable number) — these are applied client-side only. Kept
  // separate rather than one combined "total time" filter since a recipe's
  // prep and cook time are independent (e.g. long marinade + quick cook).
  maxPrepMinutes?: number;
  maxCookMinutes?: number;
  /** Ready-in limit (prep + cook), the filter sheet's single time control. */
  maxTotalMinutes?: number;
  /** Norish's Any mode: a recipe with one of the chosen tags is enough (all of them by default). */
  matchAnyTag?: boolean;
  /** Mealie's rating at least this many stars, checked on the device; an unrated recipe does not match. */
  minRating?: number;
}

// Changes made in Mealie's web app or on another phone show up after this delay on a return to
// the list (or at once with pull to refresh); writes made in this app show up immediately.
const RECIPES_RECHECK_MS = 5 * 60 * 1000;

export const EMPTY_FILTERS: RecipeFilters = {
  tags: [], categories: [], tools: [], foods: [], maxPrepMinutes: undefined, maxCookMinutes: undefined, maxTotalMinutes: undefined,
  matchAnyTag: undefined, minRating: undefined,
  maxCalories: undefined, minProtein: undefined, maxCarbs: undefined, maxFat: undefined,
};

/** Filters holding one limit (times and nutrition) rather than a list of chosen values. */
export type LimitFilterKey = 'maxPrepMinutes' | 'maxCookMinutes' | 'maxTotalMinutes' | 'minRating' | NutritionFilterKey;
const LIMIT_FILTER_KEYS: readonly string[] = ['maxPrepMinutes', 'maxCookMinutes', 'maxTotalMinutes', 'minRating', ...NUTRITION_FILTER_KEYS];
export function isLimitFilterKey(key: keyof RecipeFilters): key is LimitFilterKey {
  return LIMIT_FILTER_KEYS.includes(key);
}

/** Time and nutrition limits are checked on the device, over the complete matching set. */
export function hasDeviceFilters(filters: RecipeFilters): boolean {
  return !!filters.maxPrepMinutes || !!filters.maxCookMinutes || !!filters.maxTotalMinutes || !!filters.minRating || hasNutritionFilters(filters);
}

/** Applies the time limits, then reads and applies the nutrition limits. */
export async function applyDeviceFilters<T extends RecipeSummary>(items: readonly T[], filters: RecipeFilters): Promise<T[]> {
  const timed = items.filter(recipe => matchesTimeFilters(recipe, filters) && matchesMinRating(recipe, filters.minRating));
  return recipeNutritionIndex.filter(timed, filters);
}

export function activeFilterTotal(filters: RecipeFilters): number {
  return filters.tags.length + filters.categories.length + filters.tools.length + filters.foods.length
    + (filters.maxPrepMinutes ? 1 : 0) + (filters.maxCookMinutes ? 1 : 0) + (filters.maxTotalMinutes ? 1 : 0)
    + (filters.minRating ? 1 : 0) + nutritionFilterCount(filters);
}

/**
 * Server-side part of the recipe filters, shared by every list, favorites and
 * random request so they all agree. Several tags narrow the list: a recipe must
 * carry every selected tag, unless the Any mode asks for one of them. Categories, utensils and foods keep Mealie's
 * default (any of them), which quick category shortcuts rely on.
 */
export function recipeFilterQuery(filters: RecipeFilters) {
  return {
    tags: filters.tags,
    requireAllTags: !filters.matchAnyTag && filters.tags.length > 1,
    categories: filters.categories,
    tools: filters.tools,
    foods: filters.foods,
  };
}

// Pass a cookbook slug to scope every fetch to that cookbook's recipes —
// used by CookbookDetailScreen to get the same search/filter/pagination
// behavior as the main Recipes list, just narrowed to one cookbook.
export function useRecipes(cookbookSlug?: string) {
  const firstPageKey = cookbookSlug ? `cookbook-page:${cookbookSlug}` : 'recipes:first-page';
  const cached = readSessionCache<{ items: RecipeSummary[]; total: number; revision: number }>(firstPageKey);
  const initial = cached?.revision === getRecipeRevision() ? cached : undefined;
  const [recipes, setRecipes] = useState<RecipeSummary[]>(initial?.items ?? []);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [hasMore, setHasMore] = useState(false);
  // How many recipes match the current search/filters server-side — NOT how many
  // are currently loaded into `recipes`, which in paginated mode is just the
  // pages scrolled so far.
  const [total, setTotal] = useState(initial?.total ?? 0);
  const [filters, setFilters] = useState<RecipeFilters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<RecipeSort>(DEFAULT_SORT);
  const { favoriteIds } = useFavorites();
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const favoritesRef = useRef(false);

  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRef = useRef('');
  const filtersRef = useRef<RecipeFilters>(EMPTY_FILTERS);
  const sortRef = useRef<RecipeSort>(DEFAULT_SORT);
  const generationRef = useRef(0);
  const disposedRef = useRef(false);
  const paginationRef = useRef({ page: 1, hasMore: false, ready: false });
  const loadMoreGenerationRef = useRef<number | null>(null);
  // Recipe revision and time of the last complete read of the first pages.
  const checkedRef = useRef<{ revision: number; at: number } | null>(null);

  const clearSearchTimer = useCallback(() => {
    if (searchTimer.current !== null) clearTimeout(searchTimer.current);
    searchTimer.current = null;
  }, []);

  const beginQuery = useCallback(() => {
    clearSearchTimer();
    const generation = ++generationRef.current;
    paginationRef.current = { page: 1, hasMore: false, ready: false };
    loadMoreGenerationRef.current = null;
    setLoadingMore(false);
    setHasMore(false);
    setLoading(true);
    setError(null);
    return generation;
  }, [clearSearchTimer]);

  const fetchPage = useCallback(async (
    pageNum: number,
    searchTerm: string,
    replace: boolean,
    generation: number,
  ) => {
    const isCurrent = () => !disposedRef.current && generation === generationRef.current;
    if (!isCurrent()) return;
    const revision = getRecipeRevision();
    const startedAt = Date.now();
    try {
      const f = filtersRef.current;
      const s = sortRef.current;
      // Two things force pulling the whole matching set in one page instead of
      // paginating: a prep/cook-time bucket (Mealie has no server-side time
      // filter), and a sort with no server-side equivalent (favorites), which
      // can only order what it can see. Same trick RecipesScreen already uses
      // for "favorites only".
      //
      // perPage -1 means "every match" to Mealie (it interprets -1 as get_all,
      // uncapped — present since v2.0.0, this app's supported floor). This used
      // to be a hardcoded 1000, which SILENTLY TRUNCATED any library larger than
      // that: recipes past #1000 alphabetically were simply absent, so a
      // favorite or a quick-to-cook recipe sitting past the cutoff just never
      // appeared, with nothing to indicate the list was incomplete.
      const timed = hasDeviceFilters(f);
      const fullFetch = timed || isClientSideSort(s.key) || favoritesRef.current;
      const firstPage = !favoritesRef.current && replace && !searchTerm && f === EMPTY_FILTERS && s === DEFAULT_SORT;
      const pending = firstPage && cookbookSlug ? pendingCookbookPage(cookbookSlug) : undefined;
      const data = await (pending ?? api.getRecipes({
        page: fullFetch ? 1 : pageNum,
        perPage: fullFetch ? -1 : 50,
        search: searchTerm || undefined,
        ...recipeFilterQuery(f),
        cookbook: cookbookSlug,
        ...sortQueryParams(s),
      }));
      // Search, filters, sorting and refresh share one generation. A late page
      // from an older query must never replace or append to the current one.
      if (!isCurrent()) return;
      const items = timed ? await applyDeviceFilters(data.items, f) : data.items;
      if (!isCurrent()) return;
      if (firstPage && revision === getRecipeRevision()) {
        writeSessionCache(firstPageKey, { items, total: data.total, revision });
      }
      setRecipes(prev => isCurrent() ? (replace ? items : [...prev, ...items]) : prev);
      // `data.total` counts what the SERVER matched, so it already reflects
      // search + tags/categories/tools/foods + cookbook. It can't know about the
      // prep/cook-time buckets though (those are filtered client-side above), so
      // when either is active the honest count is what survived that filter.
      // Safe to read `items.length` here: a time filter forces `fullFetch`, so
      // `items` is the complete matching set rather than one page of it.
      setTotal(timed ? items.length : data.total);
      const nextHasMore = !fullFetch && pageNum < data.total_pages;
      paginationRef.current = { page: pageNum, hasMore: nextHasMore, ready: true };
      setHasMore(nextHasMore);
      if (replace) checkedRef.current = { revision, at: startedAt };
    } catch (e) {
      if (isCurrent()) setError(e instanceof Error ? e.message : 'Failed to load recipes');
    } finally {
      if (isCurrent()) {
        if (replace) setLoading(false);
        else {
          loadMoreGenerationRef.current = null;
          setLoadingMore(false);
        }
      }
    }
  }, [cookbookSlug, firstPageKey]);

  const refresh = useCallback(async () => {
    const generation = beginQuery();
    await fetchPage(1, searchRef.current, true, generation);
  }, [beginQuery, fetchPage]);

  // Returning to the list (tab switch, back from a recipe) checks the server quietly:
  // the loaded pages stay on screen and are replaced only when the answer differs.
  // Without a recipe write in this app and within a few minutes of the last read, nothing is asked:
  // the check re-read every loaded page (pages × 50 recipes) on every return.
  const revalidate = useCallback(async () => {
    const pagination = paginationRef.current;
    if (disposedRef.current || !pagination.ready || loadMoreGenerationRef.current !== null || searchTimer.current !== null) return;
    const checked = checkedRef.current;
    const revision = getRecipeRevision();
    const startedAt = Date.now();
    if (checked && checked.revision === revision && startedAt - checked.at < RECIPES_RECHECK_MS) return;
    const generation = generationRef.current;
    const pages = pagination.page;
    const isCurrent = () => !disposedRef.current && generation === generationRef.current
      && loadMoreGenerationRef.current === null && paginationRef.current.page === pages;
    const f = filtersRef.current;
    const s = sortRef.current;
    const timed = hasDeviceFilters(f);
    const fullFetch = timed || isClientSideSort(s.key) || favoritesRef.current;
    try {
      // One request covering every page already shown keeps the scroll position intact.
      const data = await api.getRecipes({
        page: 1, perPage: fullFetch ? -1 : pages * 50, search: searchRef.current || undefined,
        ...recipeFilterQuery(f), cookbook: cookbookSlug, ...sortQueryParams(s),
      });
      if (!isCurrent()) return;
      const items = timed ? await applyDeviceFilters(data.items, f) : data.items;
      if (!isCurrent()) return;
      setRecipes(prev => !isCurrent() || JSON.stringify(prev) === JSON.stringify(items) ? prev : items);
      setTotal(timed ? items.length : data.total);
      const nextHasMore = !fullFetch && data.total > pages * 50;
      paginationRef.current = { page: pages, hasMore: nextHasMore, ready: true };
      setHasMore(nextHasMore);
      setError(null);
      checkedRef.current = { revision, at: startedAt };
    } catch {
      // Offline or a server hiccup: keep what is already shown.
    }
  }, [cookbookSlug]);

  const loadMore = useCallback(async () => {
    const pagination = paginationRef.current;
    if (disposedRef.current || !pagination.ready || !pagination.hasMore || loadMoreGenerationRef.current !== null) return;
    const generation = generationRef.current;
    // A ref prevents duplicate onEndReached events before React renders.
    loadMoreGenerationRef.current = generation;
    setLoadingMore(true);
    await fetchPage(pagination.page + 1, searchRef.current, false, generation);
  }, [fetchPage]);

  useEffect(() => {
    disposedRef.current = false;
    void refresh();
    return () => {
      disposedRef.current = true;
      ++generationRef.current;
      clearSearchTimer();
    };
  }, [clearSearchTimer, refresh]);

  const handleSearch = useCallback((term: string) => {
    setSearch(term);
    searchRef.current = term;
    // Invalidate immediately, including the debounce window. Otherwise a
    // response for the previous text could appear under the new search term.
    const generation = beginQuery();
    searchTimer.current = setTimeout(() => {
      searchTimer.current = null;
      void fetchPage(1, term, true, generation);
    }, 400);
  }, [beginQuery, fetchPage]);

  const applyFilters = useCallback(async (next: RecipeFilters, order = sortRef.current, favorites = favoritesRef.current) => {
    setSort(order);
    sortRef.current = order;
    setFavoritesOnly(favorites);
    favoritesRef.current = favorites;
    setFilters(next);
    filtersRef.current = next;
    const generation = beginQuery();
    await fetchPage(1, searchRef.current, true, generation);
  }, [beginQuery, fetchPage]);

  const applySort = useCallback(async (next: RecipeSort) => {
    setSort(next);
    sortRef.current = next;
    const generation = beginQuery();
    await fetchPage(1, searchRef.current, true, generation);
  }, [beginQuery, fetchPage]);

  // Kept out of `fetchPage` so that favouriting something re-orders the list
  // immediately, rather than only after the next fetch.
  const sortedRecipes = useMemo(
    () => applyClientSideSort(favoritesOnly ? recipes.filter(recipe => favoriteIds.has(recipe.id)) : recipes, sort, favoriteIds),
    [recipes, sort, favoriteIds, favoritesOnly],
  );

  const activeFilterCount = activeFilterTotal(filters) + Number(favoritesOnly);

  return {
    recipes: sortedRecipes, loading, loadingMore, error,
    search, setSearch: handleSearch,
    refresh, revalidate, loadMore, hasMore, total: favoritesOnly ? sortedRecipes.length : total, favoritesOnly,
    filters, applyFilters, activeFilterCount,
    sort, applySort,
  };
}
