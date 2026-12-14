import test from 'node:test';
import assert from 'node:assert/strict';
import { collectMealRecipes, isRecipeForMeal, mealCategoryDestination } from '../src/lib/mealRecipeEligibility';
import { editWeekProposal, randomWeekPlan, saveRandomWeek } from '../src/lib/randomWeekPlan';
import type { RecipeSummary } from '../src/types';

const recipe = (id: string, categories: string[]): RecipeSummary => ({ id, name: id, slug: id, userId: 'test', groupId: 'test',
  tags: [], recipeCategory: categories.map(name => ({ name, slug: name })) });

test('French and English category identities both classify meals without rewriting them', () => {
  for (const [name, slug, expected] of [
    ['Petit Déjeuner', 'petit-dejeuner', 'breakfast'], ['Breakfast', 'breakfast', 'breakfast'],
    ['Déjeuner', 'dejeuner', 'lunch'], ['Lunch', 'lunch', 'lunch'], ['Dîner', 'diner', 'dinner'], ['Dinner', 'dinner', 'dinner'],
    ['Unknown label', 'petit-dejeuner', 'breakfast'],
  ]) {
    const category = { name, slug }; const before = { ...category };
    assert.equal(mealCategoryDestination(category), expected); assert.deepEqual(category, before);
  }
  assert.equal(mealCategoryDestination({ name: 'Dinner party ideas', slug: 'dinner-party' }), undefined);
});

test('a dinner category never becomes breakfast because of its title or tags; uncategorized recipes do not fill main meals', () => {
  const dinner = { ...recipe('breakfast-looking-title', ['Dinner']), tags: [{ name: 'Breakfast', slug: 'breakfast' }] };
  assert.equal(isRecipeForMeal(dinner, 'breakfast', true), false);
  assert.equal(isRecipeForMeal(dinner, 'lunch', true), false);
  assert.equal(isRecipeForMeal(dinner, 'dinner'), true);
  for (const meal of ['breakfast', 'lunch', 'dinner'] as const) assert.equal(isRecipeForMeal(recipe('uncategorized', []), meal, true), false);
  assert.equal(isRecipeForMeal(recipe('multiple', ['Breakfast', 'Dinner']), 'breakfast'), true);
});

test('explicit manual extras remain possible at lunch/dinner but never become a random main course or breakfast', () => {
  for (const category of ['Dessert', 'Drink', 'Accompagnement']) {
    const extra = recipe('extra', [category]);
    assert.equal(isRecipeForMeal(extra, 'breakfast', true), false);
    assert.equal(isRecipeForMeal(extra, 'lunch', true), true);
    assert.equal(isRecipeForMeal(extra, 'dinner', true), true);
    assert.equal(isRecipeForMeal(extra, 'dinner'), false);
  }
  assert.equal(isRecipeForMeal(recipe('explicit-dinner', ['Dinner', 'Dessert']), 'lunch', true), false);
  assert.equal(isRecipeForMeal(recipe('optional-snack', []), 'snack', true), true);
});

test('manual choices read every page, preserve search, deduplicate identities, and stop immediately after cancellation', async () => {
  const calls: number[] = [];
  const breakfast = recipe('breakfast', ['Breakfast']);
  const result = await collectMealRecipes(async params => {
    calls.push(params.page!); assert.equal(params.search, 'oats');
    return { page: params.page!, per_page: 100, total: 3, total_pages: 2,
      items: params.page === 1 ? [recipe('dinner', ['Dinner'])] : [breakfast, breakfast] };
  }, 'breakfast', ' oats ');
  assert.deepEqual(calls, [1, 2]); assert.deepEqual(result, [breakfast]);
  let active = true, reads = 0;
  assert.deepEqual(await collectMealRecipes(async () => {
    reads++; active = false;
    return { page: 1, per_page: 100, total: 200, total_pages: 2, items: [breakfast] };
  }, 'breakfast', '', () => active), []);
  assert.equal(reads, 1);
});

test('weekly draws have a separate eligible pool for each meal and never fall back to another type', () => {
  const recipes = [recipe('oats', ['Petit Déjeuner']), recipe('eggs', ['Breakfast']), recipe('salad', ['Lunch']), recipe('chili', ['Dinner'])];
  const today = new Date('2026-10-19T12:00:00');
  const plan = randomWeekPlan('2026-10-19', [], recipes, Math.random, [], today);
  assert.equal(plan.length, 21);
  assert.ok(plan.every(item => isRecipeForMeal(item.recipe, item.entryType)));
  const breakfasts = plan.filter(item => item.entryType === 'breakfast');
  for (let i = 0; i < 6; i += 2) assert.equal(new Set(breakfasts.slice(i, i + 2).map(item => item.recipe.id)).size, 2);
  const noBreakfasts = randomWeekPlan('2026-10-19', [], recipes.slice(2), Math.random, [], today);
  assert.equal(noBreakfasts.length, 14);
  assert.ok(noBreakfasts.every(item => item.entryType !== 'breakfast'));
  assert.deepEqual(randomWeekPlan('2026-10-19', [], [recipe('unknown', [])], Math.random, [], today), []);
});

test('an incompatible replacement preserves the original draft and an invalid batch cannot write any meal', async () => {
  const breakfast = recipe('oats', ['Breakfast']), dinner = recipe('chili', ['Dinner']);
  const draft = [{ date: '2026-10-19', entryType: 'breakfast' as const, recipe: breakfast }];
  assert.deepEqual(editWeekProposal(draft, '2026-10-19:breakfast', dinner), draft);
  await assert.rejects(saveRandomWeek([{ ...draft[0], recipe: dinner }], [], async () => assert.fail('Invalid categories must never write'), () => {}), /category/);
});

test('a legacy course without a meal destination can be replaced without reclassifying the recipe', async () => {
  const dishes = [recipe('a', []), recipe('b', ['Dessert']), recipe('c', ['Breakfast'])];
  const fetchPage = async () => ({ page: 1, per_page: 100, total: 3, total_pages: 1, items: dishes });
  assert.deepEqual(await collectMealRecipes(fetchPage, undefined), dishes);
  assert.deepEqual(await collectMealRecipes(fetchPage, 'dinner'), [dishes[1]]);
});
