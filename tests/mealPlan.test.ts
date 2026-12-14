import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { mealPlanSchema, pageSchema } from '../src/lib/mealieSchemas';
import { weekBounds } from '../src/lib/civilDate';
import { MAIN_MEAL_TYPES, MEAL_DESTINATIONS, isUnassignedMeal, mealPlanMovePayload } from '../src/lib/mealPlanPresentation';
import { MEAL_PLAN_ENTRY_TYPES, type CreateMealPlanEntry, type MealPlanEntry, type PaginatedResponse } from '../src/types';
import type * as MealPlanHook from '../src/hooks/useMealPlan';
import { isRecipeForMeal } from '../src/lib/mealRecipeEligibility';
import { repeatDates, type RepeatPlan } from '../src/lib/mealPlanRepeat';
import { MealSlotOccupiedError, mealSlotOccupied } from '../src/lib/mealPlanSlots';

const entry = (id: number, date: string): MealPlanEntry => ({
  id, date, entryType: 'lunch', groupId: 'group', householdId: 'household', userId: 'user',
});
const page = (id: number, date: string): PaginatedResponse<MealPlanEntry> => ({
  page: 1, per_page: 100, total_pages: 1, total: 1, items: [entry(id, date)],
});
const drain = () => new Promise<void>(resolve => setImmediate(resolve));
type Deps = readonly unknown[];
interface EffectSlot { deps: Deps; cleanup?: () => void }
interface PlanActionContext {
  replacement: MealPlanEntry | null;
  addInFlight: { current: boolean }; setAdding: () => void; setShowAdd: () => void;
  addDate: string; addCompleted: { current: boolean }; mounted: { current: boolean }; addMealType: string; noteText: string; t: (key: string) => string;
  addEntry: () => Promise<void>; successHaptic: () => void; refresh: () => Promise<void>; drawMealRecipe: () => Promise<{ id: string }>; isRecipeForMeal: typeof isRecipeForMeal;
  Alert: { alert: () => never };
  repeat: RepeatPlan; repeatDates: typeof repeatDates; mealSlotOccupied: typeof mealSlotOccupied; currentEntries: { current: MealPlanEntry[] };
  MealSlotOccupiedError: typeof MealSlotOccupiedError; setRepeatProgress: () => void; locale: string;
  recipe?: (recipe: { id: string }) => Promise<void>; note?: () => Promise<void>; random?: () => Promise<void>;
}
const sameDeps = (a?: Deps, b?: Deps) => Boolean(a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i])));

test('all seven Mealie 3.17 meal types can coexist in one weekly response', () => {
  const types = ['breakfast', 'lunch', 'dinner', 'side', 'snack', 'drink', 'dessert'];
  assert.deepEqual([...MEAL_PLAN_ENTRY_TYPES], types);
  const result = pageSchema(mealPlanSchema).parse({ ...page(1, '2026-10-19'),
    total: 7, items: types.map((entryType, id) => ({ ...entry(id, '2026-10-19'), entryType })),
  });
  assert.equal(result.items.length, 7);
});

test('only daily meals and optional snacks are destinations; legacy courses remain identifiable', () => {
  assert.deepEqual([...MAIN_MEAL_TYPES], ['breakfast', 'lunch', 'dinner']);
  assert.deepEqual([...MEAL_DESTINATIONS], ['breakfast', 'lunch', 'dinner', 'snack']);
  for (const entryType of MEAL_PLAN_ENTRY_TYPES) {
    assert.equal(isUnassignedMeal({ ...entry(1, '2026-10-19'), entryType }), ['side', 'drink', 'dessert'].includes(entryType));
  }
});

test('moving a legacy recipe preserves server identity, authored notes and extension fields', () => {
  const original = {
    ...entry(41, '2026-10-19'), entryType: 'dessert' as const,
    title: 'Cake for guests', text: '**Keep chilled**\nServe with coffee.', recipeId: 'cake',
    recipe: { id: 'cake', userId: 'author', groupId: 'group', name: 'Cake', slug: 'cake',
      recipeCategory: [{ id: 'dessert-category', name: 'Dessert', slug: 'dessert' }], tags: [], tools: [] },
    serverExtension: { version: 2 },
  };
  const payload = mealPlanMovePayload(original, 'lunch');
  assert.deepEqual(payload, {
    id: 41, date: '2026-10-19', entryType: 'lunch', groupId: 'group', householdId: 'household', userId: 'user',
    title: original.title, text: original.text, recipeId: 'cake', serverExtension: { version: 2 },
  });
  assert.equal(Object.hasOwn(payload, 'recipe'), false, 'PUT contains entry metadata, not nested recipe data');
  assert.equal(original.entryType, 'dessert');
  assert.equal(original.recipe.recipeCategory[0].slug, 'dessert', 'Recipe categorization is untouched');
});

test('moving a freeform note retains its exact title and text without inventing a recipe', () => {
  const original = { ...entry(42, '2026-10-19'), entryType: 'drink' as const, title: 'Homemade infusion', text: 'No sugar.\nSteep 5 minutes.' };
  assert.deepEqual(mealPlanMovePayload(original, 'breakfast'), { ...original, entryType: 'breakfast' });
  assert.equal(Object.hasOwn(mealPlanMovePayload(original, 'snack'), 'recipeId'), false);
});

function harness() {
  const slots: unknown[] = [];
  const effects: Array<{ cleanup?: () => void }> = [];
  const pendingEffects: Array<() => void> = [];
  const requests: Array<{ start: string; resolve: (value: PaginatedResponse<MealPlanEntry>) => void; reject: (error: Error) => void }> = [];
  const additions: Array<{ data: CreateMealPlanEntry; resolve: (value: MealPlanEntry) => void; reject: (error: Error) => void }> = [];
  const moves: Array<{ id: number; data: Omit<MealPlanEntry, 'recipe'>; resolve: (value: MealPlanEntry) => void; reject: (error: Error) => void }> = [];
  let cursor = 0;
  let unmounted = false;
  let updatesAfterUnmount = 0;
  let revision = 0;
  let bumpOnDelete = false;
  function slot<T>(index: number): T {
    // SAFETY: each hook slot has stable call order and is initialized before reading.
    return slots[index] as T;
  }
  const react = {
    useState<T extends MealPlanEntry[] | boolean | string | null>(initial: T) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [slot<T>(index), (next: T | ((previous: T) => T)) => {
        if (unmounted) updatesAfterUnmount++;
        // React state dispatch accepts either a value or an updater function.
        // eslint-disable-next-line anti-slop/no-runtime-typeof
        slots[index] = typeof next === 'function' ? next(slot<T>(index)) : next;
      }] as const;
    },
    useRef<T>(initial: T) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slot<{ current: T }>(index);
    },
    useCallback<T>(callback: T, deps: Deps) {
      const index = cursor++;
      const previous = slot<{ value: T; deps: Deps } | undefined>(index);
      if (!previous || !sameDeps(previous.deps, deps)) slots[index] = { value: callback, deps };
      return slot<{ value: T }>(index).value;
    },
    useEffect(effect: () => void | (() => void), deps: Deps) {
      const index = cursor++;
      const previous = slot<EffectSlot | undefined>(index);
      if (previous && sameDeps(previous.deps, deps)) return;
      const state: EffectSlot = { deps };
      slots[index] = state;
      effects.push(state);
      pendingEffects.push(() => { previous?.cleanup?.(); const cleanup = effect(); if (cleanup) state.cleanup = cleanup; });
    },
  };
  const dependencies = new Map(Object.entries({
    '../lib/mealPlanChanges': { getMealPlanRevision: () => revision },
    react, '../lib/civilDate': { weekBounds }, '../lib/mealPlanPresentation': { mealPlanMovePayload }, '../lib/mealieApi': { api: {
      getMealPlans: (start: string) => new Promise<PaginatedResponse<MealPlanEntry>>((resolve, reject) => requests.push({ start, resolve, reject })),
      createMealPlan: (data: CreateMealPlanEntry) => new Promise<MealPlanEntry>((resolve, reject) => additions.push({ data, resolve, reject })),
      updateMealPlan: (id: number, data: Omit<MealPlanEntry, 'recipe'>) => new Promise<MealPlanEntry>((resolve, reject) => moves.push({ id, data, resolve, reject })),
      deleteMealPlan: async () => { if (bumpOnDelete) revision++; },
    } },
  }));
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync('src/hooks/useMealPlan.ts', 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText, { exports, Error, require: (id: string) => {
    if (!dependencies.has(id)) throw new Error(`Unexpected dependency: ${id}`);
    return dependencies.get(id);
  } });
  // SAFETY: the real module is evaluated above with its exported hook contract.
  const hook = exports as typeof MealPlanHook;
  let week = new Date('2026-10-19T12:00:00');
  return {
    requests, additions, moves,
    markChanged: () => { revision++; },
    bumpRevisionOnDelete: () => { bumpOnDelete = true; },
    render(nextWeek?: string) {
      if (nextWeek) week = new Date(`${nextWeek}T12:00:00`);
      cursor = 0;
      const value = hook.useMealPlan(week);
      while (pendingEffects.length) pendingEffects.shift()!();
      return value;
    },
    unmount: () => { unmounted = true; effects.forEach(effect => effect.cleanup?.()); },
    get updatesAfterUnmount() { return updatesAfterUnmount; },
  };
}

test('initial focus shares the mount request instead of loading the week twice', async () => {
  const h = harness();
  const actions = h.render();
  const focused = actions.refreshIfChanged();
  const focusedAgain = actions.refreshIfChanged();
  assert.equal(h.requests.length, 1);
  h.requests[0].resolve(page(1, '2026-10-19'));
  await Promise.all([focused, focusedAgain]); await drain();
  assert.equal(h.render().loading, false);
  assert.deepEqual(Array.from(h.render().entries, item => item.id), [1]);
});

test('returning from an unchanged recipe keeps the loaded entries without a request or loading state', async () => {
  const h = harness();
  h.render();
  h.requests[0].resolve(page(1, '2026-10-19')); await drain();
  const before = h.render();
  await before.refreshIfChanged();
  await h.render().refreshIfChanged();
  const after = h.render();
  assert.equal(h.requests.length, 1);
  assert.equal(after.loading, false);
  assert.equal(after.entries, before.entries, 'Plain navigation retains the existing entries');
  assert.equal(after.error, null);
});

test('a confirmed change reloads once on focus and repeated focus shares its pending request', async () => {
  const h = harness();
  h.render();
  h.requests[0].resolve(page(1, '2026-10-19')); await drain();
  h.markChanged();
  const first = h.render().refreshIfChanged();
  const second = h.render().refreshIfChanged();
  assert.equal(h.requests.length, 2);
  h.requests[1].resolve(page(2, '2026-10-19'));
  await Promise.all([first, second]);
  assert.deepEqual(Array.from(h.render().entries, item => item.id), [2]);
  await h.render().refreshIfChanged();
  assert.equal(h.requests.length, 2, 'A successful refresh consumes the change');
});

test('a change during a pending read remains dirty after that older snapshot succeeds', async () => {
  const h = harness();
  h.render();
  h.markChanged();
  h.requests[0].resolve(page(1, '2026-10-19')); await drain();
  const refreshing = h.render().refreshIfChanged();
  assert.equal(h.requests.length, 2, 'Only the revision captured before the old GET may be consumed');
  h.requests[1].resolve(page(2, '2026-10-19')); await refreshing;
  await h.render().refreshIfChanged();
  assert.equal(h.requests.length, 2);
  assert.deepEqual(Array.from(h.render().entries, item => item.id), [2]);
});

test('a newer change during a pending conditional refresh starts a fresh read and ignores the older response', async () => {
  const h = harness();
  h.render();
  h.requests[0].resolve(page(1, '2026-10-19')); await drain();
  h.markChanged();
  const first = h.render().refreshIfChanged();
  h.markChanged();
  const second = h.render().refreshIfChanged();
  assert.equal(h.requests.length, 3);
  h.requests[2].resolve(page(3, '2026-10-19')); await second;
  h.requests[1].resolve(page(2, '2026-10-19')); await first;
  assert.deepEqual(Array.from(h.render().entries, item => item.id), [3]);
  await h.render().refreshIfChanged();
  assert.equal(h.requests.length, 3);
});

test('a failed changed-data read remains retryable on the next focus', async () => {
  const h = harness();
  h.render();
  h.requests[0].resolve(page(1, '2026-10-19')); await drain();
  h.markChanged();
  const failed = h.render().refreshIfChanged();
  h.requests[1].reject(new Error('Synthetic changed-data read failure')); await failed;
  assert.equal(h.render().error, 'Synthetic changed-data read failure');
  const retry = h.render().refreshIfChanged();
  assert.equal(h.requests.length, 3, 'A failed GET must not consume the change');
  h.requests[2].resolve(page(2, '2026-10-19')); await retry;
  assert.equal(h.render().error, null);
  await h.render().refreshIfChanged();
  assert.equal(h.requests.length, 3);
});

test('explicit refresh still reads when there are no local changes', async () => {
  const h = harness();
  h.render();
  h.requests[0].resolve(page(1, '2026-10-19')); await drain();
  const refreshing = h.render().refresh();
  assert.equal(h.requests.length, 2);
  h.requests[1].resolve(page(2, '2026-10-19')); await refreshing;
  await h.render().refreshIfChanged();
  assert.equal(h.requests.length, 2);
  assert.deepEqual(Array.from(h.render().entries, item => item.id), [2]);
});

test('a slower previous week cannot replace the currently selected week', async () => {
  const h = harness();
  h.render();
  h.render('2026-10-26');
  h.requests[1].resolve(page(2, '2026-10-26')); await drain();
  h.requests[0].resolve(page(1, '2026-10-19')); await drain();
  assert.deepEqual(Array.from(h.render().entries, item => item.id), [2]);
  assert.equal(h.render().weekStart, '2026-10-26');
  assert.equal(h.render().loading, false);
});

test('revisiting an unchanged week shows its cached meals without another request', async () => {
  const h = harness(); h.render();
  h.requests[0].resolve(page(1, '2026-10-19')); await drain();
  h.render('2026-10-26');
  assert.equal(h.render().hasLoaded, false);
  assert.equal(h.render().entries.length, 0, 'The previous week must not appear as this week');
  h.requests[1].resolve(page(2, '2026-10-26')); await drain();
  const returned = h.render('2026-10-19');
  assert.deepEqual(Array.from(returned.entries, item => item.id), [1]);
  assert.equal(returned.hasLoaded, true, 'The snapshot is usable on the first returning render');
  assert.equal(h.render().loading, false);
  await h.render().refreshIfChanged();
  assert.equal(h.requests.length, 2);
});

test('a changed cached week stays visible while refreshing and a read failure retains its meals', async () => {
  const h = harness(); h.render();
  h.requests[0].resolve(page(1, '2026-10-19')); await drain();
  h.render('2026-10-26'); h.requests[1].resolve(page(2, '2026-10-26')); await drain();
  h.markChanged(); h.render('2026-10-19');
  const pending = h.render();
  assert.equal(pending.hasLoaded, true);
  assert.equal(pending.loading, true);
  assert.deepEqual(Array.from(pending.entries, item => item.id), [1]);
  h.requests[2].reject(new Error('Synthetic offline read')); await drain();
  assert.equal(h.render().hasLoaded, true);
  assert.equal(h.render().error, 'Synthetic offline read');
  assert.deepEqual(Array.from(h.render().entries, item => item.id), [1]);
  const retry = h.render().refresh();
  h.requests[3].resolve(page(3, '2026-10-19')); await retry;
  assert.equal(h.render().error, null);
  assert.deepEqual(Array.from(h.render().entries, item => item.id), [3]);
});

test('a successfully loaded empty week is also a usable snapshot during refresh', async () => {
  const h = harness(); h.render();
  h.requests[0].resolve({ ...page(1, '2026-10-19'), total: 0, items: [] }); await drain();
  const refreshing = h.render().refresh();
  assert.equal(h.render().hasLoaded, true);
  assert.equal(h.render().loading, true);
  assert.equal(h.render().entries.length, 0);
  h.requests[1].resolve(page(2, '2026-10-19')); await refreshing;
});

test('week snapshots belong to one mounted planning session, never another account session', async () => {
  const first = harness(); first.render();
  first.requests[0].resolve(page(1, '2026-10-19')); await drain(); first.unmount();
  const other = harness(); other.render();
  assert.equal(other.render().hasLoaded, false);
  assert.equal(other.render().entries.length, 0);
  assert.equal(other.requests.length, 1);
});

test('returning to a cached week ignores a late response from the abandoned week', async () => {
  const h = harness(); h.render();
  h.requests[0].resolve(page(1, '2026-10-19')); await drain();
  h.render('2026-10-26'); h.render('2026-10-19');
  h.requests[1].resolve(page(2, '2026-10-26')); await drain();
  assert.equal(h.render().loading, false);
  assert.deepEqual(Array.from(h.render().entries, item => item.id), [1]);
});

test('confirmed additions to an empty cached week and removals survive week navigation', async () => {
  const h = harness(); h.render();
  h.requests[0].resolve({ ...page(1, '2026-10-19'), total: 0, items: [] }); await drain();
  const adding = h.render().addEntry({ date: '2026-10-20', entryType: 'lunch', title: 'Added meal' });
  h.additions[0].resolve(entry(3, '2026-10-20')); await adding;
  h.render('2026-10-26'); h.requests[1].resolve(page(2, '2026-10-26')); await drain();
  assert.deepEqual(Array.from(h.render('2026-10-19').entries, item => item.id), [3]);
  await h.render().removeEntry(3);
  h.render('2026-10-26');
  assert.equal(h.render('2026-10-19').entries.length, 0);
});

test('week caching stays bounded while browsing long date ranges', async () => {
  const h = harness();
  const dates = ['2026-10-19', '2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30'];
  for (const [index, date] of dates.entries()) {
    h.render(date); h.requests[index].resolve(page(index, date)); await drain();
  }
  assert.equal(h.render('2026-10-19').hasLoaded, false);
  assert.equal(h.requests.length, 8, 'The oldest snapshot is no longer kept after six other weeks');
});

test('changing week never carries the previous week error into the first new render', async () => {
  const h = harness(); h.render();
  h.requests[0].reject(new Error('Old week failure')); await drain();
  assert.equal(h.render().error, 'Old week failure');
  const next = h.render('2026-10-26');
  assert.equal(next.error, null);
  assert.equal(next.loading, true);
});

test('stale errors and responses after leaving the screen do not alter current state', async () => {
  const h = harness(); h.render(); h.render('2026-10-26');
  h.requests[0].reject(new Error('stale error')); await drain();
  assert.equal(h.render().error, null);
  assert.equal(h.render().loading, true);
  h.unmount(); h.requests[1].resolve(page(2, '2026-10-26')); await drain();
  assert.equal(h.updatesAfterUnmount, 0);
});

test('a completed addition for another week cannot contaminate the newly selected week', async () => {
  const h = harness();
  const first = h.render();
  h.requests[0].resolve(page(1, '2026-10-19')); await drain();
  const adding = first.addEntry({ date: '2026-10-19', entryType: 'dessert', title: 'Synthetic note' });
  h.render('2026-10-26'); h.requests[1].resolve(page(2, '2026-10-26')); await drain();
  h.additions[0].resolve(entry(3, '2026-10-19')); await adding;
  assert.deepEqual(Array.from(h.render().entries, item => item.id), [2]);
});

test('separate snacks with the same recipe remain separate planned occurrences', async () => {
  const h = harness();
  const actions = h.render();
  h.requests[0].resolve({ ...page(1, '2026-10-19'), total: 0, items: [] }); await drain();
  for (const id of [51, 52]) {
    const adding = actions.addEntry({ date: '2026-10-19', entryType: 'snack', recipeId: 'fruit' });
    h.additions.at(-1)!.resolve({ ...entry(id, '2026-10-19'), entryType: 'snack', recipeId: 'fruit' });
    await adding;
  }
  assert.deepEqual(Array.from(h.render().entries, item => [item.id, item.entryType, item.recipeId]), [[51, 'snack', 'fruit'], [52, 'snack', 'fruit']]);
});

test('moving changes only the confirmed entry and preserves multiple recipes within a meal', async () => {
  const h = harness();
  const actions = h.render();
  const legacy = { ...entry(61, '2026-10-19'), entryType: 'dessert' as const, title: 'Fruit', text: 'Cut fresh', recipeId: 'fruit' };
  const main = { ...entry(62, '2026-10-19'), recipeId: 'soup' };
  h.requests[0].resolve({ ...page(1, '2026-10-19'), total: 2, items: [legacy, main] }); await drain();
  const moving = actions.moveEntry(legacy, 'lunch');
  assert.deepEqual(Array.from(h.render().entries, item => item.entryType), ['dessert', 'lunch'], 'There is no optimistic reassignment');
  assert.equal(h.moves[0].id, legacy.id);
  assert.deepEqual(h.moves[0].data, { ...legacy, entryType: 'lunch' });
  const moved = { ...legacy, entryType: 'lunch' as const };
  h.moves[0].resolve(moved); await drain();
  h.requests[1].resolve({ ...page(1, '2026-10-19'), total: 2, items: [moved, main] }); await moving;
  assert.deepEqual(Array.from(h.render().entries, item => [item.id, item.entryType, item.recipeId]), [[61, 'lunch', 'fruit'], [62, 'lunch', 'soup']]);
});

for (const outcome of ['success', 'failure'] as const) {
  test(`a read started before a confirmed move cannot restore the old course after late ${outcome}`, async () => {
    const h = harness();
    const actions = h.render();
    const legacy = { ...entry(65, '2026-10-19'), entryType: 'dessert' as const, title: 'Fruit' };
    h.requests[0].resolve({ ...page(1, '2026-10-19'), items: [legacy] }); await drain();
    const refreshing = actions.refresh();
    assert.equal(h.render().loading, true);
    const moving = actions.moveEntry(legacy, 'lunch');
    const moved = { ...legacy, entryType: 'lunch' as const };
    h.moves[0].resolve(moved); await drain();
    assert.equal(h.requests.length, 3, 'Confirmation starts an authoritative read after the PUT');
    assert.equal(h.render().loading, true);
    assert.equal(h.render().error, null);
    assert.equal(h.render().entries[0].entryType, 'lunch');

    if (outcome === 'success') h.requests[1].resolve({ ...page(1, '2026-10-19'), items: [legacy] });
    else h.requests[1].reject(new Error('Superseded read failure'));
    await refreshing;
    assert.equal(h.render().entries[0].entryType, 'lunch');
    assert.equal(h.render().loading, true, 'The superseded read cannot settle the new authoritative read');
    assert.equal(h.render().error, null);

    h.requests[2].resolve({ ...page(1, '2026-10-19'), items: [moved] }); await moving;
    assert.equal(h.render().loading, false);
    const laterRefresh = actions.refresh();
    assert.equal(h.render().loading, true);
    h.requests[3].resolve({ ...page(1, '2026-10-19'), total: 2, items: [moved, entry(66, '2026-10-19')] });
    await laterRefresh;
    assert.deepEqual(Array.from(h.render().entries, item => item.id), [65, 66], 'Reads started after move confirmation remain current');
    assert.equal(h.render().loading, false);
  });
}

test('returning to the moved week reloads all its entries when the move completes before the pending week read', async () => {
  const h = harness();
  const actions = h.render();
  const legacy = { ...entry(67, '2026-10-19'), entryType: 'dessert' as const, title: 'Fruit' };
  const otherMeal = entry(68, '2026-10-20');
  h.requests[0].resolve({ ...page(1, '2026-10-19'), total: 2, items: [legacy, otherMeal] }); await drain();
  const moving = actions.moveEntry(legacy, 'lunch');
  h.render('2026-10-26'); h.requests[1].resolve(page(69, '2026-10-26')); await drain();
  h.markChanged();
  h.render('2026-10-19');
  assert.deepEqual(Array.from(h.render().entries, item => item.id), [67, 68], 'The returned week snapshot stays visible during its refresh');

  const moved = { ...legacy, entryType: 'lunch' as const };
  h.moves[0].resolve(moved); await drain();
  assert.equal(h.requests.length, 4, 'The confirmed move refreshes the returned week rather than cancelling its only useful read');
  assert.equal(h.requests[3].start, '2026-10-19');
  assert.equal(h.render().loading, true);
  h.requests[3].resolve({ ...page(1, '2026-10-19'), total: 2, items: [moved, otherMeal] }); await moving;
  h.requests[2].resolve({ ...page(1, '2026-10-19'), total: 2, items: [legacy, otherMeal] }); await drain();
  assert.deepEqual(Array.from(h.render().entries, item => [item.id, item.entryType]), [[67, 'lunch'], [68, 'lunch']]);
  assert.equal(h.render().loading, false);
  assert.equal(h.render().error, null);
});

test('a post-move refresh failure stays visible without retrying the confirmed mutation', async () => {
  const h = harness();
  const actions = h.render();
  const legacy = { ...entry(70, '2026-10-19'), entryType: 'drink' as const, title: 'Juice' };
  h.requests[0].resolve({ ...page(1, '2026-10-19'), items: [legacy] }); await drain();
  const moving = actions.moveEntry(legacy, 'breakfast');
  const moved = { ...legacy, entryType: 'breakfast' as const };
  h.moves[0].resolve(moved); await drain();
  h.requests[1].reject(new Error('Synthetic post-move read failure')); await moving;
  assert.equal(h.render().error, 'Synthetic post-move read failure');
  assert.equal(h.render().loading, false);
  assert.equal(h.render().entries[0].entryType, 'breakfast');
  assert.equal(h.moves.length, 1);
  assert.equal(h.requests.length, 2);

  const retryRead = actions.refresh();
  h.requests[2].resolve({ ...page(1, '2026-10-19'), items: [moved] }); await retryRead;
  assert.equal(h.render().error, null);
  assert.equal(h.moves.length, 1, 'An explicit refresh retries only GET, never PUT');
});

test('a failed reassignment leaves the original course visible and permits a later retry', async () => {
  const h = harness();
  const actions = h.render();
  const legacy = { ...entry(71, '2026-10-19'), entryType: 'side' as const, title: 'Salad' };
  h.requests[0].resolve({ ...page(1, '2026-10-19'), items: [legacy] }); await drain();
  const moving = actions.moveEntry(legacy, 'dinner');
  h.moves[0].reject(new Error('Synthetic move failure'));
  await assert.rejects(moving, /Synthetic move failure/);
  assert.deepEqual(Array.from(h.render().entries, item => [item.id, item.entryType]), [[71, 'side']]);
  const retrying = actions.moveEntry(legacy, 'dinner');
  assert.equal(h.moves.length, 2);
  const moved = { ...legacy, entryType: 'dinner' as const };
  h.moves[1].resolve(moved); await drain();
  h.requests[1].resolve({ ...page(1, '2026-10-19'), items: [moved] }); await retrying;
  assert.equal(h.render().entries[0].entryType, 'dinner');
});

test('reassignment settling after changing weeks cannot contaminate the newly selected week', async () => {
  const h = harness();
  const actions = h.render();
  const legacy = { ...entry(81, '2026-10-19'), entryType: 'drink' as const, title: 'Juice' };
  h.requests[0].resolve({ ...page(1, '2026-10-19'), items: [legacy] }); await drain();
  const moving = actions.moveEntry(legacy, 'breakfast');
  h.render('2026-10-26'); h.requests[1].resolve(page(82, '2026-10-26')); await drain();
  h.moves[0].resolve({ ...legacy, entryType: 'breakfast' }); await moving;
  assert.deepEqual(Array.from(h.render().entries, item => item.id), [82]);
});

test('reassignment settling after leaving the screen cannot update unmounted state', async () => {
  const h = harness();
  const actions = h.render();
  h.requests[0].resolve(page(1, '2026-10-19')); await drain();
  const legacy = { ...entry(91, '2026-10-19'), entryType: 'dessert' as const, title: 'Yogurt' };
  const moving = actions.moveEntry(legacy, 'dinner');
  h.unmount(); h.moves[0].resolve({ ...legacy, entryType: 'dinner' }); await moving;
  assert.equal(h.updatesAfterUnmount, 0);
});

test('recipe and random planning actions share one in-flight write guard', async () => {
  const source = readFileSync('src/hooks/usePlanningAdd.tsx', 'utf8');
  const handlers = ['addOptimistically', 'submitEntries', 'handleAddRecipe', 'handleRandom'].map(name => {
    const start = source.indexOf(`  const ${name} =`);
    const end = source.indexOf('\n  const ', start + 1);
    assert.ok(start >= 0 && end > start);
    return source.slice(start, end);
  }).join('\n');
  let writes = 0, randomCalls = 0;
  let resolve!: () => void;
  const pending = new Promise<void>(done => { resolve = done; });
  const context: PlanActionContext = {
    replacement: null,
    addInFlight: { current: false }, setAdding: () => {}, setShowAdd: () => {},
    addDate: '2026-10-19', addCompleted: { current: false }, mounted: { current: true }, addMealType: 'snack', noteText: 'Synthetic note', t: key => key,
    addEntry: () => { writes++; return pending; },
    drawMealRecipe: async () => { randomCalls++; return { id: 'synthetic-recipe' }; }, isRecipeForMeal,
    Alert: { alert: () => assert.fail('No error expected') },
    repeat: { frequency: 'once', weekdays: [1], weeks: 1 }, repeatDates, mealSlotOccupied, currentEntries: { current: [] },
    MealSlotOccupiedError, setRepeatProgress: () => {}, locale: 'fr', refresh: async () => {}, successHaptic: () => undefined,
  };
  vm.runInNewContext(ts.transpileModule(handlers
    + '\nglobalThis.recipe = handleAddRecipe; globalThis.random = handleRandom;', {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText, context);
  assert.ok(context.recipe && context.random);
  const first = context.recipe({ id: 'synthetic-recipe' });
  await context.recipe({ id: 'synthetic-recipe' }); await context.random();
  assert.equal(writes, 1); assert.equal(randomCalls, 0);
  resolve(); await first;
  assert.equal(context.addInFlight.current, false);
});

test('the shared picker replaces once, ignoring the original and never creating an extra entry', async () => {
  const page = readFileSync('src/hooks/usePlanningAdd.tsx', 'utf8');
  const handler = page.slice(page.indexOf('  const submitReplacement ='), page.indexOf('  const handleRandom ='));
  const writes: string[] = [];
  let closed = false;
  const choose: (recipe: { id: string }) => Promise<void> = vm.runInNewContext(ts.transpileModule(handler + '\nhandleAddRecipe;', {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    addInFlight: { current: false }, addCompleted: { current: false }, mounted: { current: true },
    replacement: { id: 8 }, originalId: 'old', addMealType: 'snack', isRecipeForMeal,
    randomGeneration: { current: 0 }, randomInFlight: { current: false },
    Keyboard: { dismiss() {} }, setDrawing() {}, setAdding() {}, successHaptic() {},
    setShowAdd: (visible: boolean) => { closed = !visible; },
    submitEntries: () => assert.fail('replacement must not add'),
    replaceEntry: async (target: MealPlanEntry, change: { recipe: { id: string } }) => { writes.push(target.id + '/' + change.recipe.id); },
  });
  await choose({ id: 'old' });
  assert.equal(closed, false);
  await Promise.all([choose({ id: 'new' }), choose({ id: 'another' })]);
  assert.deepEqual(writes, ['8/new']);
  assert.ok(closed);
});

test('a previewed addition shows at once as pending, then takes the confirmed entry in place', async () => {
  const h = harness(); h.render();
  h.requests[0].resolve(page(1, '2026-10-19')); await drain();
  const adding = h.render().addEntry({ date: '2026-10-20', entryType: 'dinner', title: 'Soup' }, { title: 'Soup' });
  const pending = h.render().entries;
  assert.deepEqual(Array.from(pending, item => [item.id < 0, item.title ?? null]), [[false, null], [true, 'Soup']], 'Shown before Mealie answers');
  assert.equal(h.additions.length, 1);
  h.markChanged();
  h.additions[0].resolve({ ...entry(9, '2026-10-20'), entryType: 'dinner', title: 'Soup' }); await adding;
  assert.deepEqual(Array.from(h.render().entries, item => item.id), [1, 9], 'The confirmed entry replaces the pending one');
  await h.render().refreshIfChanged();
  assert.equal(h.requests.length, 1, 'Its own confirmed write does not reload the whole week on the next focus');
});

test('a refused previewed addition disappears again and reports the refusal', async () => {
  const h = harness(); h.render();
  h.requests[0].resolve(page(1, '2026-10-19')); await drain();
  const adding = h.render().addEntry({ date: '2026-10-20', entryType: 'lunch', recipeId: 'pasta' }, { title: 'Pasta' });
  assert.equal(h.render().entries.length, 2);
  h.additions[0].reject(new Error('Synthetic refusal'));
  await assert.rejects(adding, /Synthetic refusal/);
  assert.deepEqual(Array.from(h.render().entries, item => item.id), [1]);
  h.render('2026-10-26'); h.requests[1].resolve(page(2, '2026-10-26')); await drain();
  assert.deepEqual(Array.from(h.render('2026-10-19').entries, item => item.id), [1], 'No pending entry remains in the cached week');
});

test('another change during an own write still reloads the week on the next focus', async () => {
  const h = harness(); h.render();
  h.requests[0].resolve(page(1, '2026-10-19')); await drain();
  const adding = h.render().addEntry({ date: '2026-10-20', entryType: 'snack', title: 'Fruit' }, { title: 'Fruit' });
  h.markChanged(); h.markChanged();
  h.additions[0].resolve({ ...entry(5, '2026-10-20'), entryType: 'snack', title: 'Fruit' }); await adding;
  void h.render().refreshIfChanged();
  assert.equal(h.requests.length, 2, 'A change made elsewhere is not hidden by the own write');
});

test('an own removal does not reload the week on the next focus', async () => {
  const h = harness(); h.render();
  h.requests[0].resolve(page(1, '2026-10-19')); await drain();
  h.bumpRevisionOnDelete();
  await h.render().removeEntry(1);
  await h.render().refreshIfChanged();
  assert.equal(h.requests.length, 1);
  assert.equal(h.render().entries.length, 0);
});
