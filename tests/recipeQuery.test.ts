import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as recipeSort from '../src/lib/recipeSort';
import type * as RecipeHook from '../src/hooks/useRecipes';
import type { PaginatedResponse, RecipeSummary } from '../src/types';
import type { RecipeQueryParams } from '../src/lib/mealieApi';

// Run the actual hook with a small state/effect host and deferred synthetic API.
// Native modules, real network requests and device storage are never loaded.
const source = ts.transpileModule(
  readFileSync(new URL('../src/hooks/useRecipes.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;
const drain = () => new Promise<void>(resolve => setImmediate(resolve));
type Deps = readonly unknown[];
const sameDeps = (left?: Deps, right?: Deps) => Boolean(left && right && left.length === right.length && left.every((value, i) => Object.is(value, right[i])));
type Page = PaginatedResponse<RecipeSummary>;
interface EffectSlot { deps?: Deps; cleanup?: () => void }

function page(id: string, total = 1, totalPages = 1): Page {
  return { items: [{ id, name: id, slug: id, userId: 'synthetic-user', groupId: 'synthetic-group', tags: [], recipeCategory: [] }], page: 1, per_page: 50, total, total_pages: totalPages };
}

function harness(book?: string, favoriteIds = new Set<string>()) {
  const slots: unknown[] = [];
  const effects: Array<{ cleanup?: () => void }> = [];
  const pendingEffects: Array<() => void> = [];
  const timers = new Map<number, () => void>();
  const requests: Array<{ params: RecipeQueryParams; resolve: (result: Page) => void; reject: (error: Error) => void }> = [];
  let cursor = 0;
  let nextTimer = 0;
  let unmounted = false;
  let updatesAfterUnmount = 0;
  function readSlot<T>(index: number): T {
    // SAFETY: the real hook has a fixed hook order; each slot is initialized
    // and subsequently read by the same useState/useRef/useMemo/useEffect call.
    return slots[index] as T;
  }
  type State = string | number | boolean | null | RecipeSummary[] | RecipeHook.RecipeFilters | recipeSort.RecipeSort;
  const react = {
    useState<T extends State>(initial: T) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [readSlot<T>(index), (next: T | ((previous: T) => T)) => {
        if (unmounted) updatesAfterUnmount++;
        // React's state setter contract explicitly dispatches values or updater functions.
        // eslint-disable-next-line anti-slop/no-runtime-typeof
        slots[index] = typeof next === 'function' ? next(readSlot<T>(index)) : next;
      }] as const;
    },
    useRef<T>(initial: T) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return readSlot<{ current: T }>(index);
    },
    useMemo<T>(factory: () => T, deps: Deps) {
      const index = cursor++;
      const previous = readSlot<{ value: T; deps: Deps } | undefined>(index);
      if (!previous || !sameDeps(previous.deps, deps)) slots[index] = { value: factory(), deps };
      return readSlot<{ value: T }>(index).value;
    },
    useCallback<T>(callback: T, deps: Deps) { return react.useMemo(() => callback, deps); },
    useEffect(effect: () => void | (() => void), deps?: Deps) {
      const index = cursor++;
      const previous = readSlot<EffectSlot | undefined>(index);
      if (previous && sameDeps(previous.deps, deps)) return;
      const entry: EffectSlot = { deps };
      slots[index] = entry;
      effects.push(entry);
      pendingEffects.push(() => {
        previous?.cleanup?.();
        const cleanup = effect();
        if (cleanup) entry.cleanup = cleanup;
      });
    },
  };
  const exports = {};
  let recipeRevision = 0;
  const dependencies = new Map(Object.entries({
    react,
    '../lib/recipeSort': recipeSort,
    '../lib/cookbookCache': { pendingCookbookPage: () => undefined },
    '../lib/sessionCache': { readSessionCache: () => undefined, writeSessionCache: () => {} },
    '../lib/recipeChanges': { getRecipeRevision: () => recipeRevision },
    '../lib/mealieApi': { api: { getRecipes: (params: RecipeQueryParams) => new Promise<Page>((resolve, reject) => requests.push({ params, resolve, reject })) } },
    '../lib/timeEstimate': { matchesPrepTimeBucket: () => true, matchesCookTimeBucket: () => true },
    '../lib/recipeNutritionFilter': { hasNutritionFilters: () => false, nutritionFilterCount: () => 0, NUTRITION_FILTER_KEYS: ['maxCalories', 'minProtein', 'maxCarbs', 'maxFat'] },
    '../lib/recipeNutritionIndex': { recipeNutritionIndex: { filter: async (items: unknown[]) => items } },
    '../lib/recipeRating': { matchesMinRating: () => true },
    '../context/FavoritesContext': { useFavorites: () => ({ favoriteIds }) },
  }));
  vm.runInNewContext(source, {
    exports, Error,
    setTimeout: (callback: () => void) => { const id = ++nextTimer; timers.set(id, callback); return id; },
    clearTimeout: (id: number) => { timers.delete(id); },
    require: (id: string) => {
      if (!dependencies.has(id)) throw new Error(`Unexpected hook dependency: ${id}`);
      return dependencies.get(id);
    },
  });
  // SAFETY: the actual useRecipes module was executed into this export object;
  // its TypeScript public contract supplies the callable hook and filter constant.
  const hook = exports as typeof RecipeHook;
  const render = () => {
    cursor = 0;
    const value = hook.useRecipes(book);
    while (pendingEffects.length) pendingEffects.shift()!();
    return value;
  };
  return {
    requests, render,
    markRecipesChanged: () => { recipeRevision++; },
    filters: (category: string) => ({ ...hook.EMPTY_FILTERS, categories: [category] }),
    runSearchDelay: () => {
      const callbacks = [...timers.values()];
      timers.clear();
      callbacks.forEach(callback => callback());
    },
    get pendingTimers() { return timers.size; },
    get updatesAfterUnmount() { return updatesAfterUnmount; },
    unmount: () => { unmounted = true; effects.forEach(effect => effect.cleanup?.()); },
  };
}

test('rapid category changes keep the latest result, count and pagination after a slower previous response', async () => {
  const h = harness();
  h.render();
  h.requests[0].resolve(page('initial'));
  await drain();
  void h.render().applyFilters(h.filters('lunch'));
  void h.render().applyFilters(h.filters('dinner'));
  h.requests[2].resolve(page('dinner-result', 12, 2));
  await drain();
  h.requests[1].resolve(page('lunch-result', 90, 9));
  await drain();
  const result = h.render();
  assert.deepEqual([...result.filters.categories], ['dinner']);
  assert.deepEqual(Array.from(result.recipes, recipe => recipe.id), ['dinner-result']);
  assert.equal(result.total, 12);
  assert.equal(result.hasMore, true);
  assert.equal(result.loading, false);
  void result.loadMore();
  assert.equal(h.requests[3].params.page, 2);
  assert.deepEqual(Array.from(h.requests[3].params.categories ?? []), ['dinner']);
  h.unmount();
});

test('stale failures cannot show errors or stop loading a newer sort or refresh', async () => {
  const h = harness();
  h.render();
  void h.render().applySort({ key: 'created', direction: 'desc' });
  h.requests[0].reject(new Error('old request failed'));
  await drain();
  assert.equal(h.render().error, null);
  assert.equal(h.render().loading, true);
  void h.render().refresh();
  h.requests[1].resolve(page('old-sort', 44, 4));
  await drain();
  assert.equal(h.render().loading, true);
  assert.equal(h.render().recipes.length, 0);
  assert.equal(h.requests[2].params.orderBy, 'created_at');
  h.requests[2].resolve(page('refreshed', 3));
  await drain();
  assert.equal(h.render().recipes[0].id, 'refreshed');
  assert.equal(h.render().total, 3);
  assert.equal(h.render().loading, false);
  h.unmount();
});

test('pagination is single-flight and old pages cannot append or advance a new category', async () => {
  const h = harness();
  h.render();
  h.requests[0].resolve(page('initial', 150, 3));
  await drain();
  const current = h.render();
  void current.loadMore();
  void current.loadMore();
  assert.equal(h.requests.length, 2, 'repeated end-reached events share one pending page');
  void h.render().applyFilters(h.filters('dinner'));
  void h.render().loadMore();
  assert.equal(h.requests.length, 3, 'pagination waits for the new first page');
  h.requests[1].resolve(page('stale-page-2', 150, 3));
  await drain();
  assert.equal(h.render().loading, true);
  assert.equal(h.render().loadingMore, false);
  assert.deepEqual(Array.from(h.render().recipes, recipe => recipe.id), ['initial']);
  h.requests[2].resolve(page('dinner-page-1', 70, 2));
  await drain();
  void h.render().loadMore();
  assert.equal(h.requests[3].params.page, 2);
  h.requests[3].resolve(page('dinner-page-2', 70, 2));
  await drain();
  assert.deepEqual(Array.from(h.render().recipes, recipe => recipe.id), ['dinner-page-1', 'dinner-page-2']);
  assert.equal(h.render().hasMore, false);
  assert.equal(h.render().loadingMore, false);
  h.unmount();
});

test('typing invalidates in-flight results before debounce and a category tap consumes the latest search once', async () => {
  const h = harness();
  h.render();
  h.render().setSearch('rice');
  h.requests[0].resolve(page('obsolete-unfiltered-result'));
  await drain();
  assert.equal(h.render().loading, true);
  assert.equal(h.render().recipes.length, 0);
  // Call both actions without a render between them, as can happen in one batch.
  const current = h.render();
  current.setSearch('salmon');
  void current.applyFilters(h.filters('lunch'));
  assert.equal(h.requests[1].params.search, 'salmon');
  assert.equal(h.pendingTimers, 0);
  h.runSearchDelay();
  assert.equal(h.requests.length, 2, 'the superseded debounce must not fetch again');
  h.requests[1].resolve(page('salmon-lunch'));
  await drain();
  assert.equal(h.render().search, 'salmon');
  assert.equal(h.render().recipes[0].id, 'salmon-lunch');
  h.unmount();
});

test('only the latest debounced search runs and unmount clears timers and ignores pending replies', async () => {
  const h = harness();
  h.render();
  h.render().setSearch('rice');
  h.render().setSearch('salmon');
  assert.equal(h.pendingTimers, 1);
  h.runSearchDelay();
  assert.equal(h.requests.length, 2);
  assert.equal(h.requests[1].params.search, 'salmon');
  h.render().setSearch('broccoli');
  h.unmount();
  assert.equal(h.pendingTimers, 0);
  h.runSearchDelay();
  h.requests[0].resolve(page('late-initial'));
  h.requests[1].reject(new Error('late-search-error'));
  await drain();
  assert.equal(h.requests.length, 2);
  assert.equal(h.updatesAfterUnmount, 0);
});

test('returning to the list revalidates quietly over every loaded page and keeps the list when offline', async () => {
  const h = harness();
  h.render();
  void h.render().revalidate();
  assert.equal(h.requests.length, 1, 'the first load is not duplicated by a focus revalidation');
  h.requests[0].resolve(page('first', 120, 3));
  await drain();
  void h.render().loadMore();
  h.requests[1].resolve({ ...page('second', 120, 3), page: 2 });
  await drain();
  const ids = () => Array.from(h.render().recipes, recipe => recipe.id);
  void h.render().revalidate();
  assert.equal(h.requests.length, 2, 'without a recipe write in this app, a return asks nothing within minutes of the last read');
  h.markRecipesChanged();
  void h.render().revalidate();
  assert.equal(h.render().loading, false, 'no spinner and no reset list while revalidating');
  assert.deepEqual(ids(), ['first', 'second']);
  assert.deepEqual([h.requests[2].params.page, h.requests[2].params.perPage], [1, 100], 'one request covers the two pages shown');
  h.requests[2].reject(new Error('Synthetic offline'));
  await drain();
  assert.deepEqual(ids(), ['first', 'second']);
  assert.equal(h.render().error, null);
  void h.render().revalidate();
  assert.equal(h.requests.length, 4, 'a failed check is retried on the next return');
  h.requests[3].resolve({ ...page('first', 121, 3), items: [...page('first').items, ...page('renamed').items] });
  await drain();
  assert.deepEqual(ids(), ['first', 'renamed']);
  assert.equal(h.render().total, 121);
  assert.equal(h.render().hasMore, true);
  void h.render().loadMore();
  assert.equal(h.requests[4].params.page, 3, 'pagination continues after the pages already shown');
  h.unmount();
});

test('tag filters require every selected tag, combine with search, categories and sort, and drop stale replies', async () => {
  const h = harness();
  h.render();
  h.requests[0].resolve(page('initial'));
  await drain();
  h.render().setSearch('soup');
  h.runSearchDelay();
  h.requests[1].resolve(page('soup'));
  await drain();
  void h.render().applySort({ key: 'created', direction: 'desc' });
  h.requests[2].resolve(page('sorted'));
  await drain();
  const base = h.render().filters;
  void h.render().applyFilters({ ...base, tags: ['healthy'], categories: ['dinner'] });
  void h.render().applyFilters({ ...base, tags: ['healthy', 'quick'], categories: ['dinner'] });
  const [single, both] = [h.requests[3].params, h.requests[4].params];
  assert.deepEqual(Array.from(single.tags ?? []), ['healthy']);
  assert.equal(single.requireAllTags, false, 'one tag needs no all-tags flag');
  assert.deepEqual(Array.from(both.tags ?? []), ['healthy', 'quick']);
  assert.equal(both.requireAllTags, true);
  assert.deepEqual(Array.from(both.categories ?? []), ['dinner']);
  assert.equal(both.search, 'soup');
  assert.equal(both.orderBy, 'created_at');
  h.requests[4].resolve(page('healthy-and-quick'));
  await drain();
  h.requests[3].resolve(page('stale-healthy-only', 40, 1));
  await drain();
  const result = h.render();
  assert.deepEqual(Array.from(result.recipes, recipe => recipe.id), ['healthy-and-quick']);
  assert.equal(result.total, 1);
  assert.equal(result.activeFilterCount, 3, 'each selected tag counts as an active filter');
  h.unmount();
});

test("Norish's Any mode asks Mealie for one of the chosen tags, All (the default) for every one", () => {
  const hook = readFileSync('src/hooks/useRecipes.ts', 'utf8');
  assert.match(hook, /requireAllTags: !filters\.matchAnyTag && filters\.tags\.length > 1,/);
  assert.match(hook, /matchAnyTag: undefined, minRating: undefined,/, 'Clear all resets both');
});

test('a minimum rating keeps recipes rated at least that much, never an unrated one, and counts as one filter', async () => {
  const { matchesMinRating } = await import('../src/lib/recipeRating');
  assert.equal(matchesMinRating({ rating: 4 }, 4), true);
  assert.equal(matchesMinRating({ rating: 3.5 }, 4), false);
  assert.equal(matchesMinRating({}, 1), false);
  assert.equal(matchesMinRating({}, undefined), true);
  const hook = readFileSync('src/hooks/useRecipes.ts', 'utf8');
  assert.match(hook, /matchesTimeFilters\(recipe, filters\) && matchesMinRating\(recipe, filters\.minRating\)/);
  assert.match(hook, /\+ \(filters\.minRating \? 1 : 0\) \+ nutritionFilterCount\(filters\);/);
  assert.match(hook, /'maxTotalMinutes', 'minRating', \.\.\.NUTRITION_FILTER_KEYS/);
  assert.match(hook, /!!filters\.minRating \|\| hasNutritionFilters\(filters\)/);
});

test('book filters, order and favorites apply in a single scoped query and count only matches', async () => {
  const h = harness('book-id', new Set(['liked']));
  h.render();
  h.requests[0].resolve(page('initial'));
  await drain();
  void h.render().applyFilters(h.filters('lunch'), { key: 'created', direction: 'desc' }, true);
  assert.equal(h.requests.length, 2);
  const request = h.requests[1];
  assert.equal(request.params.cookbook, 'book-id');
  assert.equal(request.params.perPage, -1);
  assert.deepEqual(Array.from(request.params.categories ?? []), ['lunch']);
  request.resolve({ ...page('liked', 2), items: [...page('liked').items, ...page('other').items] });
  await drain();
  const result = h.render();
  assert.equal(result.total, 1);
  assert.equal(result.recipes[0].id, 'liked');
  assert.equal(result.hasMore, false);
  assert.equal(result.sort.key, 'created');
});
