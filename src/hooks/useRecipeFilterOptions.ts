import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/mealieApi';
import type { RecipeCategory, RecipeFood, RecipeTag, RecipeTool } from '../types';

export interface FilterOptionSets {
  tags: RecipeTag[];
  categories: RecipeCategory[];
  tools: RecipeTool[];
  foods: RecipeFood[];
}

const EMPTY_OPTIONS: FilterOptionSets = { tags: [], categories: [], tools: [], foods: [] };

// Module-level, not per-hook: these lists describe the whole server and barely
// change, but the foods table in particular is big (Mealie seeds thousands of
// entries), so refetching it per screen instance was the bulk of the delay when
// opening the filter modal or "What Can I Make?". Cached here, the first open in
// a session pays for it once and every open after that is instant — including
// across screens, since RecipesScreen and CookbookDetailScreen each hold their
// own copy of this hook.
//
// `inFlight` dedupes concurrent callers so two screens opening at once share a
// single round trip rather than racing two identical ones.
let optionsCache: FilterOptionSets | null = null;
let inFlight: Promise<FilterOptionSets> | null = null;
// The quick category shortcuts need only the categories: the Recipes tab reads them alone and
// leaves tags, utensils and the large foods table until the filter sheet is opened.
let categoriesCache: RecipeCategory[] | null = null;
let categoriesInFlight: Promise<RecipeCategory[]> | null = null;
let cacheGeneration = 0;
const resetListeners = new Set<() => void>();

// The editor can show the same choices immediately while it refreshes them.
export function cachedClassifications() {
  return { categories: categoriesCache, tags: optionsCache?.tags };
}

// MUST be called on logout / server switch — otherwise the next account sees the
// previous server's tags, categories, tools and foods. Wired into AuthContext.
export function clearRecipeFilterOptionsCache(): void {
  cacheGeneration += 1;
  optionsCache = null;
  inFlight = null;
  categoriesCache = null;
  categoriesInFlight = null;
  for (const reset of resetListeners) reset();
}

async function fetchOptions(): Promise<FilterOptionSets> {
  const [tagData, catData, toolData, foodData] = await Promise.all([
    api.getTags(), api.getCategories(), api.getTools(), api.getFoods(),
  ]);
  return {
    tags: tagData.items, categories: catData.items,
    tools: toolData.items, foods: foodData.items,
  };
}

// Shared by RecipesScreen and CookbookDetailScreen so the tag/category/tool/food
// lists are fetched once per session rather than once per screen.
export function useRecipeFilterOptions() {
  const [options, setOptions] = useState<FilterOptionSets>(
    optionsCache ?? (categoriesCache ? { ...EMPTY_OPTIONS, categories: categoriesCache } : EMPTY_OPTIONS));
  const [loading, setLoading] = useState(Boolean(inFlight));
  const [loaded, setLoaded] = useState(optionsCache !== null);
  const [error, setError] = useState(false);
  const mounted = useRef(true);
  const requestGeneration = useRef(0);
  const pending = useRef(false);
  useEffect(() => {
    mounted.current = true;
    const reset = () => {
      requestGeneration.current += 1;
      pending.current = false;
      setOptions(EMPTY_OPTIONS);
      setLoading(false);
      setLoaded(false);
      setError(false);
    };
    resetListeners.add(reset);
    return () => {
      mounted.current = false;
      requestGeneration.current += 1;
      resetListeners.delete(reset);
    };
  }, []);

  const ensureLoaded = useCallback(async () => {
    if (!mounted.current || pending.current) return;
    if (optionsCache) {
      // Already fetched this session — adopt it without a spinner or a request.
      setOptions(optionsCache);
      setLoaded(true);
      setError(false);
      setLoading(false);
      return;
    }
    const generation = ++requestGeneration.current;
    const session = cacheGeneration;
    const isCurrent = () => mounted.current && generation === requestGeneration.current && session === cacheGeneration;
    pending.current = true;
    setLoading(true);
    setError(false);
    const request = inFlight ?? fetchOptions();
    inFlight = request;
    try {
      const result = await request;
      // Cache only a complete response for the current authenticated session.
      // Unmounting one caller does not cancel the shared request for others.
      if (session === cacheGeneration) { optionsCache = result; categoriesCache = result.categories; }
      if (isCurrent()) {
        setOptions(result);
        setLoaded(true);
      }
    } catch {
      if (isCurrent()) setError(true);
    } finally {
      if (inFlight === request) inFlight = null;
      if (isCurrent()) {
        pending.current = false;
        setLoading(false);
      }
    }
  }, []);

  /** Only the categories, for the quick shortcuts; a failure leaves them empty until the next call. */
  const ensureCategories = useCallback(async () => {
    if (!mounted.current || optionsCache) return;
    if (categoriesCache) {
      const categories = categoriesCache;
      setOptions(current => current.categories === categories ? current : { ...current, categories });
      return;
    }
    const generation = requestGeneration.current;
    const session = cacheGeneration;
    const request = categoriesInFlight ?? api.getCategories().then(page => page.items);
    categoriesInFlight = request;
    try {
      const categories = await request;
      if (session === cacheGeneration) categoriesCache = categories;
      if (mounted.current && generation === requestGeneration.current && session === cacheGeneration && !optionsCache) {
        setOptions(current => ({ ...current, categories }));
      }
    } catch {
      // The shortcuts stay hidden; opening the filter sheet reads everything and reports errors.
    } finally {
      if (categoriesInFlight === request) categoriesInFlight = null;
    }
  }, []);

  return { options, loading, loaded, error, ensureLoaded, ensureCategories };
}

type ListFilterKey = 'tags' | 'categories' | 'tools' | 'foods';

export function filterOptionName(options: FilterOptionSets, key: ListFilterKey, value: string): string {
  switch (key) {
    case 'tags': return options.tags.find(t => t.slug === value)?.name ?? value;
    case 'categories': return options.categories.find(c => c.slug === value)?.name ?? value;
    case 'tools': return options.tools.find(t => t.slug === value)?.name ?? value;
    case 'foods': return options.foods.find(f => f.id === value)?.name ?? value;
  }
}
