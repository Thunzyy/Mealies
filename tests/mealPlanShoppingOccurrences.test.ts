import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { actorFromUser, type ShoppingActor } from '../src/lib/shoppingCollaboration';
import type { ShoppingRequestScope } from '../src/lib/mealieApi';
import type { RecipeIngredient } from '../src/types';

interface Entry {id: number; recipeId?: string}
type Week = {start: string; end: string};
type Action = (weeks: Week[], withoutQuantities?: boolean) => Promise<number>;
interface HandlerContext {handle?: Action}

function harness(pages: Record<string, Entry[]>, failure?: Error) {
  const source = readFileSync('src/hooks/useShoppingLists.ts', 'utf8');
  const start = source.indexOf('  const addFromMealPlanWeeks =');
  const end = source.indexOf('  const addRecipes =', start);
  assert.ok(start >= 0 && end > start);
  const additions: Array<{listId: string; recipeIds: string[]; quantity?: number; actor?: ShoppingActor; withoutQuantities?: boolean}> = [];
  const ranges: Week[] = [];
  let refreshed = 0;
  const context: HandlerContext = {};
  vm.runInNewContext(ts.transpileModule(source.slice(start, end) + '\nglobalThis.handle = addFromMealPlanWeeks;', {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText, Object.assign(context, {
    listId: 'synthetic-list',
    user: { id: 'synthetic-planner', username: 'planner', fullName: 'Synthetic planner' },
    actorFromUser,
    requestScope: { serverUrl: 'https://synthetic-planner.example', token: 'synthetic-token', isCurrent: () => true },
    useCallback: (callback: Action) => callback,
    runMutation: (callback: () => Promise<number>) => callback(),
    refresh: async () => {refreshed++;},
    api: {
      getMealPlans: async (start: string, end: string) => {
        ranges.push({start, end});
        if (failure) throw failure;
        return {items: pages[start] ?? []};
      },
      addRecipesToShoppingList: async (listId: string, recipeIds: string[], quantity?: number, actor?: ShoppingActor, _scope?: ShoppingRequestScope, _ingredients?: RecipeIngredient[], withoutQuantities?: boolean) => {
        additions.push({listId, recipeIds, quantity, actor, withoutQuantities});
      },
    },
  }));
  assert.ok(context.handle);
  return {handle: context.handle, additions, ranges, refreshed: () => refreshed};
}

test('shopping quantities count every planned meal while overlapping ranges deduplicate only the same entry', async () => {
  const h = harness({
    first: [{id: 1, recipeId: 'rice'}, {id: 2, recipeId: 'soup'}, {id: 3, recipeId: 'rice'}, {id: 4}],
    second: [{id: 3, recipeId: 'rice'}, {id: 4}, {id: 5, recipeId: 'rice'}],
  });
  const count = await h.handle([{start: 'first', end: 'first-end'}, {start: 'second', end: 'second-end'}]);
  assert.equal(count, 4);
  assert.equal(h.additions.length, 1, 'One bulk mutation prevents partial multi-request additions');
  assert.equal(h.additions[0].listId, 'synthetic-list');
  assert.deepEqual(Array.from(h.additions[0].recipeIds), ['rice', 'soup', 'rice', 'rice']);
  assert.equal(h.additions[0].quantity, 1);
  assert.deepEqual(h.additions[0].actor, { id: 'synthetic-planner', name: 'Synthetic planner' });
  assert.deepEqual(h.ranges, [{start: 'first', end: 'first-end'}, {start: 'second', end: 'second-end'}]);
  assert.equal(h.refreshed(), 1);
});

test('no ranges or note-only meals do not add ingredients', async () => {
  const h = harness({notes: [{id: 1}, {id: 2}]});
  assert.equal(await h.handle([]), 0);
  assert.equal(h.ranges.length, 0);
  assert.equal(await h.handle([{start: 'notes', end: 'notes-end'}]), 0);
  assert.equal(h.additions.length, 0);
  assert.equal(h.refreshed(), 0);
});

test('failure to read any requested meal range cannot create a partial shopping addition', async () => {
  const h = harness({}, new Error('read failed'));
  await assert.rejects(h.handle([{start: 'first', end: 'end'}]), /read failed/);
  assert.equal(h.additions.length, 0);
  assert.equal(h.refreshed(), 0);
});

test('planning passes the explicit quantity-free choice without changing meal selection', async () => {
  const h = harness({ first: [{ id: 1, recipeId: 'rice' }, { id: 2, recipeId: 'rice' }] });
  assert.equal(await h.handle([{ start: 'first', end: 'end' }], true), 2);
  assert.equal(h.additions[0].withoutQuantities, true);
  assert.deepEqual([...h.additions[0].recipeIds], ['rice', 'rice']);
});
