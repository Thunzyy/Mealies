import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNutritionLoader, dayNutritionTotal, nutritionState, planningNutrientAmount, planningNutrients,
  planningRecipeKey, planningRecipeRefs, type NutritionResult, type PlanningNutritionState } from '../src/lib/planningNutrition';
import type { MealPlanEntry, RecipeNutrition, RecipeSummary } from '../src/types';
import de from '../src/i18n/locales/de.json';
import en from '../src/i18n/locales/en.json';
import es from '../src/i18n/locales/es.json';
import fr from '../src/i18n/locales/fr.json';
import pt from '../src/i18n/locales/pt.json';

const drain = () => new Promise<void>(resolve => setImmediate(resolve));
const recipe = (id: string, updatedAt?: string): RecipeSummary =>
  ({ id, slug: `slug-${id}`, name: id, userId: 'u', groupId: 'g', tags: [], recipeCategory: [], updatedAt });
const entry = (id: number, summary?: RecipeSummary): MealPlanEntry =>
  ({ id, groupId: 'g', householdId: 'h', userId: 'u', date: '2026-12-03', entryType: 'lunch', recipe: summary, recipeId: summary?.id });
const ready = (nutrition?: RecipeNutrition): PlanningNutritionState => ({ status: 'ready', nutrition });

test('only the four planning nutrients are kept, in display order, and empty fields are absent', () => {
  const values = planningNutrients({ fatContent: '12', calories: ' 420 ', fiberContent: '5', sodiumContent: '300', proteinContent: '' });
  assert.deepEqual(values.map(value => [value.key, value.text, value.amount]), [['calories', '420', 420], ['fatContent', '12', 12]]);
  assert.deepEqual(planningNutrients(undefined), []);
  assert.deepEqual(planningNutrients({}), []);
});

test('amounts accept plain numbers and the expected unit only; other text stays text', () => {
  assert.equal(planningNutrientAmount('calories', '330 kcal'), 330);
  assert.equal(planningNutrientAmount('calories', '330 Calories'), 330);
  assert.equal(planningNutrientAmount('proteinContent', '12,5'), 12.5);
  assert.equal(planningNutrientAmount('proteinContent', '12.5 g'), 12.5);
  assert.equal(planningNutrientAmount('fatContent', '7 grams'), 7);
  assert.equal(planningNutrientAmount('calories', '1380 kJ'), null);
  assert.equal(planningNutrientAmount('proteinContent', '250 mg'), null);
  assert.equal(planningNutrientAmount('carbohydrateContent', 'about 30 g'), null);
  assert.equal(planningNutrientAmount('carbohydrateContent', '20-30 g'), null);
  assert.equal(planningNutrientAmount('calories', '0'), 0);
  const [freeText] = planningNutrients({ calories: 'environ 300' });
  assert.equal(freeText.text, 'environ 300');
  assert.equal(freeText.amount, null);
});

test('a complete day sums one serving of every planned dish, counting a repeated recipe twice', () => {
  const soup = { calories: '200', proteinContent: '10', carbohydrateContent: '20', fatContent: '5' };
  const total = dayNutritionTotal([ready(soup), ready(soup), ready({ calories: '350 kcal', proteinContent: '20 g', carbohydrateContent: '30', fatContent: '12.5' })]);
  assert.ok(total);
  assert.equal(total.partial, false);
  assert.equal(total.entries, 3);
  assert.equal(total.complete, 3);
  assert.deepEqual(total.nutrients.map(item => [item.key, item.amount, item.complete]),
    [['calories', 750, true], ['proteinContent', 40, true], ['carbohydrateContent', 70, true], ['fatContent', 22.5, true]]);
});

test('partial coverage is explicit per nutrient and never fills a gap', () => {
  const total = dayNutritionTotal([
    ready({ calories: '400', proteinContent: '30', carbohydrateContent: '45', fatContent: '10' }),
    ready({ calories: '250' }),
    ready(undefined), // a note or a recipe without values
    { status: 'failed' },
  ]);
  assert.ok(total);
  assert.equal(total.partial, true);
  assert.equal(total.entries, 4);
  assert.equal(total.complete, 1);
  assert.deepEqual(total.nutrients.map(item => [item.key, item.amount, item.counted, item.complete]),
    [['calories', 650, 2, false], ['proteinContent', 30, 1, false], ['carbohydrateContent', 45, 1, false], ['fatContent', 10, 1, false]]);
});

test('free text values make the total partial instead of being guessed', () => {
  const total = dayNutritionTotal([ready({ calories: '300' }), ready({ calories: 'about 500' })]);
  assert.ok(total);
  assert.deepEqual(total.nutrients.map(item => [item.key, item.amount, item.complete]), [['calories', 300, false]]);
  assert.equal(total.partial, true);
});

test('no total while a recipe is loading, for a single dish, or without any numeric value', () => {
  const values = { calories: '300', proteinContent: '10', carbohydrateContent: '10', fatContent: '10' };
  assert.equal(dayNutritionTotal([ready(values), { status: 'pending' }]), null);
  assert.equal(dayNutritionTotal([ready(values)]), null);
  assert.equal(dayNutritionTotal([]), null);
  assert.equal(dayNutritionTotal([ready(undefined), ready({ calories: 'n/a' })]), null);
});

test('recipe keys follow the server version so an edited recipe is read again', () => {
  assert.equal(planningRecipeKey(recipe('a', '2026-12-01T10:00:00')), 'a@2026-12-01T10:00:00');
  assert.equal(planningRecipeKey(recipe('a')), 'a@');
  assert.equal(planningRecipeKey(undefined), undefined);
  const a = recipe('a');
  const refs = planningRecipeRefs([entry(1, a), entry(2, a), entry(3), entry(4, recipe('b'))]);
  assert.deepEqual(refs, [{ key: 'a@', id: 'a', slug: 'slug-a' }, { key: 'b@', id: 'b', slug: 'slug-b' }]);
});

test('entry states: notes have no values, unknown recipes are pending, failures stay unavailable', () => {
  const results = new Map<string, NutritionResult>([['a@', { calories: '1' }], ['b@', null], ['c@', 'failed']]);
  assert.deepEqual(nutritionState(entry(1), results), { status: 'ready' });
  assert.deepEqual(nutritionState(entry(2, recipe('a')), results), { status: 'ready', nutrition: { calories: '1' } });
  assert.deepEqual(nutritionState(entry(3, recipe('b')), results), { status: 'ready' });
  assert.deepEqual(nutritionState(entry(4, recipe('c')), results), { status: 'failed' });
  assert.deepEqual(nutritionState(entry(5, recipe('d')), results), { status: 'pending' });
});

function fakeServer() {
  const calls: Array<{ slug: string; resolve: (value: { id: string; nutrition?: RecipeNutrition }) => void; reject: (error: Error) => void }> = [];
  const fetchRecipe = (slug: string) => new Promise<{ id: string; nutrition?: RecipeNutrition }>((resolve, reject) => calls.push({ slug, resolve, reject }));
  return { calls, fetchRecipe };
}

test('the loader reads each recipe version once, with bounded concurrency', async () => {
  const server = fakeServer();
  const published: Array<[string, NutritionResult]> = [];
  const loader = createNutritionLoader(server.fetchRecipe, (key, value) => published.push([key, value]), 2);
  const refs = ['a', 'b', 'c'].map(id => ({ key: `${id}@`, id, slug: `slug-${id}` }));
  loader.load(refs);
  loader.load(refs);
  assert.deepEqual(server.calls.map(call => call.slug), ['slug-a', 'slug-b']);
  server.calls[0].resolve({ id: 'a', nutrition: { calories: '100' } });
  await drain();
  assert.deepEqual(server.calls.map(call => call.slug), ['slug-a', 'slug-b', 'slug-c']);
  server.calls[1].resolve({ id: 'b' });
  server.calls[2].resolve({ id: 'c', nutrition: { fatContent: '3' } });
  await drain();
  loader.load(refs);
  assert.equal(server.calls.length, 3);
  assert.deepEqual(published, [['a@', { calories: '100' }], ['b@', null], ['c@', { fatContent: '3' }]]);
});

test('the loader retries a failure on the next load and rejects a mismatched recipe', async () => {
  const server = fakeServer();
  const published: Array<[string, NutritionResult]> = [];
  const loader = createNutritionLoader(server.fetchRecipe, (key, value) => published.push([key, value]));
  const ref = { key: 'a@', id: 'a', slug: 'slug-a' };
  loader.load([ref]);
  server.calls[0].reject(new Error('offline'));
  await drain();
  loader.load([ref]);
  server.calls[1].resolve({ id: 'renamed-other-recipe', nutrition: { calories: '9' } });
  await drain();
  assert.deepEqual(published, [['a@', 'failed'], ['a@', 'failed']]);
});

test('responses arriving after the screen closed are ignored', async () => {
  const server = fakeServer();
  const published: Array<[string, NutritionResult]> = [];
  const loader = createNutritionLoader(server.fetchRecipe, (key, value) => published.push([key, value]), 1);
  loader.load([{ key: 'a@', id: 'a', slug: 'slug-a' }, { key: 'b@', id: 'b', slug: 'slug-b' }]);
  loader.close();
  server.calls[0].resolve({ id: 'a', nutrition: { calories: '1' } });
  await drain();
  assert.deepEqual(published, []);
  assert.equal(server.calls.length, 1);
});

test('planning nutrition copy exists in every app language', () => {
  const keys = ['nutritionEntry', 'nutritionDayTotal', 'nutritionPartial_one', 'nutritionPartial_other', 'nutritionAtLeast'];
  for (const [language, copy] of Object.entries({ de, en, es, fr, pt })) {
    const mealPlan = new Map(Object.entries(copy.mealPlan));
    const text = (key: string) => String(mealPlan.get(key) ?? '');
    for (const key of keys) assert.ok(text(key).trim(), `${language}: mealPlan.${key}`);
    assert.match(text('nutritionAtLeast'), /\{\{value\}\}/, language);
    assert.match(text('nutritionPartial_other'), /\{\{count\}\}.*\{\{total\}\}/s, language);
  }
});

test('the planning screen reads nutrition only in the expanded view and never writes it', () => {
  const screen = readFileSync('src/screens/MealPlanScreen.tsx', 'utf8');
  assert.match(screen, /usePlanningNutrition\(entries, !compact\)/);
  assert.match(screen, /nutrition=\{compact \? undefined : nutrition\}/);
  const hook = readFileSync('src/hooks/usePlanningNutrition.ts', 'utf8');
  assert.match(hook, /api\.getRecipe\(/);
  assert.doesNotMatch(hook, /api\.(update|create|patch|delete)/i);
});
