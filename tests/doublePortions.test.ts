import test from 'node:test';
import assert from 'node:assert/strict';
import { randomWeekPlan, saveRandomWeek, type WeekProposal } from '../src/lib/randomWeekPlan';
import { DEFAULT_NUTRITION_GOALS, readNutritionGoals, type NutritionGoals } from '../src/lib/nutritionGoals';
import { entryPortions, PLAN_PORTIONS_PREFIX, planPortionsKey, portionedState, prunePlanPortions, readPlanPortions, scaledNutrition, withEntryPortions } from '../src/lib/planPortions';
import type { MealPlanEntry, RecipeNutrition, RecipeSummary } from '../src/types';

const recipe = (id: string, meals: string[]): RecipeSummary => ({ id, slug: id, name: id, userId: 'u', groupId: 'g', tags: [],
  recipeCategory: meals.map(name => ({ name, slug: name })) });
const values = new Map<string, RecipeNutrition>([['b', { calories: '300' }], ['l', { calories: '500' }], ['d', { calories: '600' }]]);
const library = [recipe('b', ['breakfast']), recipe('l', ['lunch']), recipe('d', ['dinner'])];
const sunday = new Date('2026-10-25T08:00:00');
const seeded = (seed: number) => () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
const goalsAt = (calories: number): NutritionGoals => ({ ...DEFAULT_NUTRITION_GOALS, objective: 'maintain', targets: { calories } });
const plan = (calories: number, doublePortions = true, choices: WeekProposal[] = [], existing: MealPlanEntry[] = [], portionsOf?: (entry: MealPlanEntry) => number) =>
  randomWeekPlan('2026-10-19', existing, library, seeded(3), [], sunday, [], choices, undefined,
    { goals: goalsAt(calories), nutritionOf: item => values.get(item.id) ?? null, attempts: 8, doublePortions, portionsOf });
const portionsByMeal = (proposals: WeekProposal[]) => Object.fromEntries(proposals.map(item => [item.entryType, item.portions ?? 1]));

test('the draw doubles a meal only where it brings the day closer to the goals', () => {
  assert.deepEqual(portionsByMeal(plan(2800)), { breakfast: 2, lunch: 2, dinner: 2 }, 'every meal doubled lands exactly on 2 800');
  assert.deepEqual(portionsByMeal(plan(2000)), { breakfast: 1, lunch: 1, dinner: 2 }, 'only dinner doubled lands on 2 000');
  assert.deepEqual(portionsByMeal(plan(1400)), { breakfast: 1, lunch: 1, dinner: 1 }, 'one serving each already meets the goal');
});

test('without the option, or without balancing, no meal is doubled', () => {
  assert.ok(plan(2800, false).every(item => item.portions === undefined));
  const plain = randomWeekPlan('2026-10-19', [], library, seeded(3), [], sunday);
  assert.ok(plain.every(item => item.portions === undefined));
});

test('a doubled meal chosen by hand or already planned counts twice in the day', () => {
  const manual: WeekProposal = { date: '2026-10-25', entryType: 'dinner', recipe: library[2], manual: true, portions: 2 };
  // Dinner ×2 (1 200) is kept; 2 000 then needs breakfast ×1 and lunch ×1 (300 + 500).
  const withManual = plan(2000, true, [manual]);
  assert.deepEqual(portionsByMeal(withManual), { dinner: 2, breakfast: 1, lunch: 1 });
  const planned: MealPlanEntry = { id: 7, date: '2026-10-25', entryType: 'dinner', groupId: 'g', householdId: 'h', userId: 'u', recipe: library[2] };
  const withPlanned = plan(2000, true, [], [planned], entry => entry.id === 7 ? 2 : 1);
  assert.deepEqual(portionsByMeal(withPlanned), { breakfast: 1, lunch: 1 });
});

test('saving hands each created entry back with its proposal, so its portions can be kept', async () => {
  const proposals: WeekProposal[] = [{ date: '2026-10-25', entryType: 'dinner', recipe: library[2], portions: 2 }];
  const saved: [WeekProposal, number | undefined][] = [];
  await saveRandomWeek(proposals, [], async data => ({ id: 42, ...data, groupId: 'g', householdId: 'h', userId: 'u' }),
    (proposal, entry) => saved.push([proposal, entry?.id]), undefined, () => sunday);
  assert.deepEqual(saved.map(([proposal, id]) => [proposal.portions, id]), [[2, 42]]);
});

test('portions are kept per server and account, by entry, and forgotten after 60 days', () => {
  assert.equal(planPortionsKey('https://mealie.example/', 'user'), PLAN_PORTIONS_PREFIX + ':https%3A%2F%2Fmealie.example:user');
  assert.equal(planPortionsKey('', 'user'), null);
  assert.deepEqual(readPlanPortions('not json'), {});
  assert.deepEqual(readPlanPortions('{"5":{"portions":2,"date":"2026-10-25"},"6":{"portions":7,"date":"x"}}'), { 5: { portions: 2, date: '2026-10-25' } });
  let stored = withEntryPortions({}, 5, '2026-10-25', 2);
  assert.equal(entryPortions(stored, 5), 2);
  assert.equal(entryPortions(stored, 6), 1);
  stored = withEntryPortions(stored, 5, '2026-10-25', 1);
  assert.deepEqual(stored, {}, 'one serving is the default and needs no entry');
  const old = withEntryPortions(withEntryPortions({}, 1, '2026-08-01', 2), 2, '2026-10-01', 2);
  assert.deepEqual(Object.keys(prunePlanPortions(old, new Date('2026-10-25T12:00:00'))), ['2']);
});

test('a doubled entry shows and sums twice Mealie\'s numbers; free text is kept as written', () => {
  assert.deepEqual(scaledNutrition({ calories: '330 kcal', proteinContent: '12,5 g', fatContent: '10', fiberContent: 'a lot' }, 2),
    { calories: '660 kcal', proteinContent: '25 g', fatContent: '20', fiberContent: 'a lot' });
  assert.deepEqual(scaledNutrition({ carbohydrateContent: '10,3 g' }, 2), { carbohydrateContent: '20,6 g' });
  const same = { calories: '330' };
  assert.equal(scaledNutrition(same, 1), same);
  assert.equal(scaledNutrition(undefined, 2), undefined);
});

test('the random dialog starts with double portions off unless chosen in the goals', () => {
  assert.equal(DEFAULT_NUTRITION_GOALS.doublePortions, false);
  assert.equal(readNutritionGoals('{"targets":{"calories":2000},"doublePortions":true}').doublePortions, true);
  assert.equal(readNutritionGoals('{"targets":{"calories":2000},"doublePortions":"yes"}').doublePortions, false);
});

test('a planned entry\'s nutrition follows its stored portions, unknown values stay unknown', () => {
  assert.deepEqual(portionedState({ status: 'ready', nutrition: { calories: '600' } }, 2), { status: 'ready', nutrition: { calories: '1200' } });
  assert.deepEqual(portionedState({ status: 'pending' }, 2), { status: 'pending' });
  assert.deepEqual(portionedState({ status: 'failed' }, 2), { status: 'failed' });
  const one = { status: 'ready' as const, nutrition: { calories: '600' } };
  assert.equal(portionedState(one, 1), one);
});

test('the dialog offers the option under balancing and a ×2 chip per proposal; the planning shows and sums it', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (path: string) => readFileSync(path, 'utf8');
  const dialog = read('src/components/RandomWeekDialog.tsx');
  assert.match(dialog, /const doubling = balancing && \(doubleChoice \?\? goals\.doublePortions\);/);
  assert.match(dialog, /\{!drawn && balancing && <ActionButton label=\{t\('mealPlan\.doublePortions'\)\} selected=\{doubling\}/);
  assert.match(dialog, /<ActionButton compact label="×2" selected=\{item\.portions === 2\}/);
  assert.match(dialog, /if \(proposal\.portions === 2 && entry\) doubled\.push/);
  const screen = read('src/screens/MealPlanScreen.tsx');
  assert.match(screen, /portionedState\(servingNutrition\(entry\), portionsOf\(entry\)\)/);
  assert.match(screen, /portionsOf=\{portionsOf\}/);
  assert.match(screen, /if \(portionsOf\(entry\) !== 1\) void setPortions\(\[\{ entryId: entry\.id, date: entry\.date, portions: 1 \}\]\)/);
  assert.match(read('src/components/PlanningDayMeals.tsx'), /\{doubled \? <Text style=\{styles\.portions\}>\{' {2}×2'\}<\/Text> : null\}/);
  assert.match(read('src/components/PlanningDayMeals.tsx'), /nutritionText\.spoken\(nutrients, doubled \? 2 : 1\)/, 'a doubled meal is never spoken as per serving');
  for (const language of ['en', 'fr', 'de', 'es', 'pt']) {
    const locale = JSON.parse(read(`src/i18n/locales/${language}.json`));
    for (const key of ['doublePortions', 'doublePortionsHint', 'doublePortionFor', 'doublePortion', 'nutritionEntryDouble']) assert.ok(locale.mealPlan[key], `${language} mealPlan.${key}`);
    assert.ok(locale.nutritionGoals.doublePortions, `${language} nutritionGoals.doublePortions`);
  }
  assert.match(read('src/hooks/useTodayPlannedNutrition.ts'), /portionedState\(nutrition\(entry\), entryPortions\(portions, entry\.id\)\)/);
  assert.match(read('src/components/HomeWidgetSync.tsx'), /subscribePlanPortions\(sync\)/);
  assert.match(read('src/components/settings/NutritionGoalsSettings.tsx'), /\{balanceRandom && <HouseholdToggle label=\{t\('nutritionGoals\.doublePortions'\)\}/);
});
