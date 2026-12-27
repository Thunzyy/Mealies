import assert from 'node:assert/strict';
import Module from 'node:module';
import test from 'node:test';
import { clearSessionCache } from '../src/lib/sessionCache';

const recipe = { id: 'a', slug: 'a', updatedAt: '1' };
let calls = 0;
let pause: Promise<void> | undefined;
const path = require.resolve('../src/lib/mealieApi');
const stub = new Module(path);
stub.loaded = true;
stub.exports = { api: { async getRecipe(id: string) {
  const calories = String(++calls);
  await pause;
  return { id, nutrition: { calories } };
} } };
require.cache[path] = stub;
const loaded = import('../src/lib/recipeNutritionIndex');

test('clearing the session forgets nutrition even when the next session has the same recipe version', async () => {
  const { recipeNutritionIndex: index } = await loaded;
  const first = await index.read(recipe);
  assert.equal(index.peek(recipe), first);
  clearSessionCache();
  assert.equal(index.peek(recipe), undefined);
  assert.notDeepEqual(await index.read(recipe), first);
});

test('queued reads cannot start in the next session and late answers cannot replace its nutrition', async () => {
  const { recipeNutritionIndex: index } = await loaded;
  clearSessionCache();
  calls = 0;
  let resume!: () => void;
  pause = new Promise<void>(resolve => { resume = resolve; });
  const rows = Array.from({ length: 8 }, (_, i) => ({ ...recipe, id: String(i), slug: String(i) }));
  const pending = Promise.allSettled(rows.map(row => index.read(row)));
  assert.equal(calls, 6);
  clearSessionCache();
  pause = undefined;
  const next = index.read(rows[0]);
  resume();
  const results = await pending;
  const fresh = await next;
  assert.ok(results.every(result => result.status === 'rejected'));
  assert.equal(calls, 7);
  assert.equal(index.peek(rows[0]), fresh);
  assert.equal(index.peek(rows[7]), undefined);
});

test('a filter stops fetching old rows after the session ends', async () => {
  const { recipeNutritionIndex: index } = await loaded;
  clearSessionCache();
  calls = 0;
  let resume!: () => void;
  pause = new Promise<void>(resolve => { resume = resolve; });
  const rows = Array.from({ length: 8 }, (_, i) => ({ id: String(i), slug: String(i) }));
  const pending = index.filter(rows, { maxCalories: 10 });
  clearSessionCache();
  pause = undefined;
  resume();
  await assert.rejects(pending, /Nutrition unavailable/);
  assert.equal(calls, 6);
  assert.equal(index.peek(rows[0]), undefined);
});
