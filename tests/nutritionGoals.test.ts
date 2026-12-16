import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_NUTRITION_GOALS, GOAL_RULES, dayGoalPenalty, goalStatus, hasNutritionGoals, nutritionGoalsKey, parseGoalInput, readNutritionGoals,
  type NutritionGoals,
} from '../src/lib/nutritionGoals';
import { dayNutritionTotal } from '../src/lib/planningNutrition';
import { randomWeekPlan } from '../src/lib/randomWeekPlan';
import type { MealPlanEntry, RecipeNutrition, RecipeSummary } from '../src/types';

const read = (path: string) => readFileSync(path, 'utf8');

test('stored goals keep every readable value and drop only a damaged one', () => {
  assert.deepEqual(readNutritionGoals(null), DEFAULT_NUTRITION_GOALS);
  assert.deepEqual(readNutritionGoals('not json'), DEFAULT_NUTRITION_GOALS);
  // Goals saved before the body profile existed were typed by hand.
  assert.deepEqual(readNutritionGoals(JSON.stringify({ objective: 'cut', targets: { calories: 1800, proteinContent: -3, fatContent: 'x' }, balanceRandom: false })),
    { objective: 'cut', targets: { calories: 1800 }, balanceRandom: false, doublePortions: false, body: {}, rate: 0.5, mode: 'custom' });
  const stored = readNutritionGoals(JSON.stringify({ objective: 'loss', targets: {}, balanceRandom: true, mode: 'computed', rate: 0.75, targetWeightKg: 70,
    savedOn: '2026-12-05', body: { sex: 'female', birthYear: 1990, heightCm: 165, weightKg: 'x', activity: 'flying' } }));
  assert.deepEqual(stored.body, { sex: 'female', birthYear: 1990, heightCm: 165 });
  assert.equal(stored.rate, 0.75); assert.equal(stored.mode, 'computed'); assert.equal(stored.targetWeightKg, 70); assert.equal(stored.savedOn, '2026-12-05');
  assert.equal(readNutritionGoals(JSON.stringify({ rate: 3 })).rate, 0.5);
  assert.equal(readNutritionGoals(JSON.stringify({ objective: 'bulk' })).objective, 'maintain');
  assert.equal(hasNutritionGoals(DEFAULT_NUTRITION_GOALS), false);
  assert.equal(hasNutritionGoals({ ...DEFAULT_NUTRITION_GOALS, targets: { fatContent: 60 } }), true);
});

test('goals are kept per server and account', () => {
  assert.equal(nutritionGoalsKey('https://Mealie.example/app/', 'u1'), nutritionGoalsKey('https://mealie.example/app', 'u1'));
  assert.notEqual(nutritionGoalsKey('https://mealie.example', 'u1'), nutritionGoalsKey('https://mealie.example', 'u2'));
  assert.notEqual(nutritionGoalsKey('https://mealie.example/a', 'u1'), nutritionGoalsKey('https://mealie.example/b', 'u1'));
  assert.equal(nutritionGoalsKey('ftp://mealie.example', 'u1'), null);
  assert.equal(nutritionGoalsKey('', 'u1'), null);
});

test('goal fields accept a comma and empty means no goal', () => {
  assert.deepEqual(parseGoalInput(''), { valid: true });
  assert.deepEqual(parseGoalInput('2 200'), { valid: true, value: 2200 });
  assert.deepEqual(parseGoalInput('62,5'), { valid: true, value: 62.5 });
  for (const bad of ['0', '-5', 'abc', '1e5', '200000']) assert.equal(parseGoalInput(bad).valid, false, bad);
});

test('the objective decides how each value is judged', () => {
  assert.equal(GOAL_RULES.maintain.calories, 'target');
  assert.deepEqual(GOAL_RULES.loss, { calories: 'max', proteinContent: 'min', carbohydrateContent: 'target', fatContent: 'target' });
  assert.deepEqual(GOAL_RULES.cut, { calories: 'max', proteinContent: 'min', carbohydrateContent: 'max', fatContent: 'max' });
  // Target: ±10 %.
  assert.equal(goalStatus({ amount: 2000, complete: true }, 2200, 'target'), 'met');
  assert.equal(goalStatus({ amount: 1900, complete: true }, 2200, 'target'), 'under');
  assert.equal(goalStatus({ amount: 2500, complete: true }, 2200, 'target'), 'over');
  // Maximum: up to +5 %, and any amount below is fine.
  assert.equal(goalStatus({ amount: 1200, complete: true }, 1800, 'max'), 'met');
  assert.equal(goalStatus({ amount: 1900, complete: true }, 1800, 'max'), 'over');
  // Minimum: from −5 %.
  assert.equal(goalStatus({ amount: 135, complete: true }, 140, 'min'), 'met');
  assert.equal(goalStatus({ amount: 100, complete: true }, 140, 'min'), 'under');
});

test('a partial day never reads as within a target or a cap, but can prove an overshoot or a reached minimum', () => {
  assert.equal(goalStatus({ amount: 2100, complete: false }, 2200, 'target'), 'incomplete');
  assert.equal(goalStatus({ amount: 1200, complete: false }, 1800, 'max'), 'incomplete');
  assert.equal(goalStatus({ amount: 100, complete: false }, 140, 'min'), 'incomplete');
  assert.equal(goalStatus({ amount: 2600, complete: false }, 2200, 'target'), 'over');
  assert.equal(goalStatus({ amount: 2000, complete: false }, 1800, 'max'), 'over');
  assert.equal(goalStatus({ amount: 150, complete: false }, 140, 'min'), 'met');
});

test('the day penalty is zero on target and grows with the distance, skipping unknown values', () => {
  const goals: NutritionGoals = { ...DEFAULT_NUTRITION_GOALS, objective: 'maintain', targets: { calories: 2000, proteinContent: 100 } };
  assert.equal(dayGoalPenalty({ calories: 2000, proteinContent: 100 }, goals), 0);
  assert.ok(dayGoalPenalty({ calories: 2400, proteinContent: 100 }, goals) > dayGoalPenalty({ calories: 2100, proteinContent: 100 }, goals));
  assert.equal(dayGoalPenalty({ calories: 2000 }, goals), 0);
  const cut: NutritionGoals = { ...goals, objective: 'cut' };
  // Above a cap costs more than the same distance below it.
  assert.ok(dayGoalPenalty({ calories: 2200 }, cut) > dayGoalPenalty({ calories: 1800 }, cut));
});

test('with goals, one dish is already a day total', () => {
  const one = [{ status: 'ready' as const, nutrition: { calories: '600' } }];
  assert.equal(dayNutritionTotal(one), null);
  assert.equal(dayNutritionTotal(one, { minEntries: 1 })?.nutrients[0].amount, 600);
});

const recipe = (id: string, meals: string[]): RecipeSummary => ({ id, slug: id, name: id, userId: 'u', groupId: 'g', tags: [],
  recipeCategory: meals.map(name => ({ name, slug: name })) });
const values = new Map<string, RecipeNutrition>([
  ['b-light', { calories: '300' }], ['b-heavy', { calories: '900' }],
  ['l-light', { calories: '500' }], ['l-heavy', { calories: '1200' }],
  ['d-light', { calories: '600' }], ['d-heavy', { calories: '1300' }],
]);
const library = [recipe('b-light', ['breakfast']), recipe('b-heavy', ['breakfast']), recipe('l-light', ['lunch']), recipe('l-heavy', ['lunch']),
  recipe('d-light', ['dinner']), recipe('d-heavy', ['dinner']), recipe('d-unknown', ['dinner'])];
const sunday = new Date('2026-10-25T08:00:00');
const seeded = (seed: number) => () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };

test('balancing keeps the random combination closest to the goals and skips recipes without the goal values', () => {
  const goals: NutritionGoals = { ...DEFAULT_NUTRITION_GOALS, objective: 'maintain', targets: { calories: 1400 } };
  for (const seed of [1, 2, 3, 4, 5]) {
    const plan = randomWeekPlan('2026-10-19', [], library, seeded(seed), [], sunday, [], [], undefined,
      { goals, nutritionOf: item => values.get(item.id) ?? null, attempts: 40 });
    assert.deepEqual(plan.map(item => item.recipe.id).sort(), ['b-light', 'd-light', 'l-light'], `seed ${seed}`);
  }
});

test('a day already planned counts toward its total, and a meal without any recipe with values keeps its usual pool', () => {
  const goals: NutritionGoals = { ...DEFAULT_NUTRITION_GOALS, objective: 'cut', targets: { calories: 1200 } };
  const existing: MealPlanEntry[] = [{ id: 1, date: '2026-10-25', entryType: 'lunch', groupId: 'g', householdId: 'h', userId: 'u', recipe: library[3] }];
  const plan = randomWeekPlan('2026-10-19', existing, library, seeded(7), [], sunday, [], [], undefined,
    { goals, nutritionOf: item => values.get(item.id) ?? null, attempts: 40 });
  // Lunch already holds 1 200 kcal: the cap favours the lightest breakfast and dinner.
  assert.deepEqual(plan.map(item => item.recipe.id).sort(), ['b-light', 'd-light']);
  const unknownDinners = library.filter(item => !item.id.startsWith('d-') || item.id === 'd-unknown');
  const fallback = randomWeekPlan('2026-10-19', [], unknownDinners, seeded(7), [], sunday, [], [], undefined,
    { goals, nutritionOf: item => values.get(item.id) ?? null, attempts: 40 });
  assert.equal(fallback.find(item => item.entryType === 'dinner')?.recipe.id, 'd-unknown', 'no dinner declares its values: the usual pool is kept');
});

test('without balancing the draw is unchanged', () => {
  const plain = randomWeekPlan('2026-10-19', [], library, seeded(3), [], sunday);
  const unbalanced = randomWeekPlan('2026-10-19', [], library, seeded(3), [], sunday, [], [], undefined, undefined);
  assert.deepEqual(unbalanced, plain);
  const noTargets = randomWeekPlan('2026-10-19', [], library, seeded(3), [], sunday, [], [], undefined,
    { goals: DEFAULT_NUTRITION_GOALS, nutritionOf: () => null });
  assert.deepEqual(noTargets, plain);
});

test('the planning compares day totals with the goals in the detailed view only, in rings with written sums and a spoken status', () => {
  const tiles = read('src/components/PlanningNutrition.tsx');
  assert.match(tiles, /dayNutritionTotal\(states, \{ minEntries: withGoals \? 1 : 2 \}\)/);
  assert.match(tiles, /goalStatus\(item, target, GOAL_RULES\[withGoals\.objective\]\[item\.key\]\)/);
  // The status is spoken, never written on screen: "sum / goal" carries it without color.
  assert.match(tiles, /t\(`mealPlan\.goalStatus\.\$\{goal\.status\}`\)/);
  assert.doesNotMatch(tiles, /statusIcons|styles\.status\b|nutritionPartial/);
  assert.match(tiles, /<Text style=\{styles\.goal\}> \/ \{goal\.text\}<\/Text>/);
  assert.match(tiles, /<ProgressRing size=\{GAUGE\}[^>]*span=\{0\.75\}/);
  assert.match(tiles, /<ProgressRing size=\{RING\}/);
  // A partial sum is never drawn as reached.
  assert.match(tiles, /status === 'incomplete' \? colors\.textDisabled/);
  const screen = read('src/screens/MealPlanScreen.tsx');
  assert.match(screen, /goals=\{compact \? undefined : goals\}/);
  // Goals open from the profile card, above Personal.
  assert.match(read('src/components/settings/NutritionGoalsEntry.tsx'), /\{open && focused && <NutritionGoalsSettings onClose=\{\(\) => setOpen\(false\)\} \/>\}/);
  const hook = read('src/hooks/useNutritionGoals.ts');
  assert.doesNotMatch(hook, /mealieApi|api\./, 'goals never leave the phone');
  for (const lang of ['fr', 'en', 'de', 'es', 'pt']) {
    const locale = JSON.parse(read(`src/i18n/locales/${lang}.json`));
    for (const key of ['title', 'save', 'continue', 'setUp', 'stepOf', 'pace', 'custom', 'invalid', 'balanceRandom', 'clear']) assert.ok(locale.nutritionGoals[key], `${lang}.nutritionGoals.${key}`);
    for (const objective of ['maintain', 'loss', 'cut']) {
      assert.ok(locale.nutritionGoals.objectives[objective], `${lang}.${objective}`);
    }
    for (const status of ['met', 'under', 'over', 'incomplete']) assert.ok(locale.mealPlan.goalStatus[status], `${lang}.goalStatus.${status}`);
    for (const key of ['balanceGoals', 'balanceGoalsHint', 'balanceReading', 'goalSpoken']) assert.ok(locale.mealPlan[key], `${lang}.mealPlan.${key}`);
  }
});

test('muscle gain judges energy and protein as minimums', () => {
  assert.deepEqual(GOAL_RULES.gain, { calories: 'min', proteinContent: 'min', carbohydrateContent: 'target', fatContent: 'target' });
  assert.equal(goalStatus({ amount: 2700, complete: true }, 2900, 'min'), 'under');
  assert.equal(goalStatus({ amount: 3000, complete: true }, 2900, 'min'), 'met');
  // A stored gain pace survives a reload; an unknown one falls back.
  assert.equal(readNutritionGoals(JSON.stringify({ objective: 'gain', rate: 0.1 })).rate, 0.1);
  assert.equal(readNutritionGoals(JSON.stringify({ objective: 'gain', rate: 0.3 })).rate, 0.5);
  const gain: NutritionGoals = { ...DEFAULT_NUTRITION_GOALS, objective: 'gain', targets: { calories: 3000 } };
  // Below an energy minimum costs more than the same distance above it.
  assert.ok(dayGoalPenalty({ calories: 2700 }, gain) > dayGoalPenalty({ calories: 3300 }, gain));
});
