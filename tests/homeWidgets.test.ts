import assert from 'node:assert/strict';
import test from 'node:test';
import {
  homeWidgetTimeline, placeholderWidgetProps, signedOutWidgetProps, withoutNulls, type HomeWidgetCopy, type HomeWidgetInput,
} from '../src/lib/homeWidgets';
import type { NutritionResult } from '../src/lib/planningNutrition';
import type { MealPlanEntry, MealPlanEntryType } from '../src/types';

const copy: HomeWidgetCopy = {
  today: 'Today',
  tomorrow: 'Tomorrow',
  nextHeading: 'Next meal',
  caloriesHeading: 'Calories',
  nothingPlanned: 'Nothing planned',
  refresh: 'Open the app to refresh',
  signedOut: 'Signed out',
  noGoal: 'No calorie goal',
  mealType: type => type,
  time: hhmm => hhmm,
  number: value => String(Math.round(value)),
  kcal: amount => `${amount} kcal`,
  left: amount => `${amount} kcal left`,
  atMostLeft: amount => `at most ${amount} kcal left`,
  over: amount => `${amount} kcal over`,
  planned: (planned, goal) => `${planned} / ${goal} kcal planned`,
  missing: count => `${count} without kcal`,
  more: count => `+${count}`,
  tomorrowAt: time => `Tomorrow · ${time}`,
};

let nextId = 1;
const entry = (date: string, entryType: MealPlanEntryType, name: string | null, title?: string): MealPlanEntry => ({
  id: nextId++, groupId: 'g', householdId: 'h', userId: 'u', date, entryType, title,
  recipe: name ? { id: `r-${name}`, userId: 'u', groupId: 'g', slug: name, name, updatedAt: '1', tags: [], recipeCategory: [] } : undefined,
});
const kcal = (...pairs: [string, string | null][]) => new Map<string, NutritionResult>(
  pairs.map(([name, calories]) => [`r-${name}@1`, calories === null ? null : { calories }]));

const HOURS = { breakfast: '08:00', lunch: '12:30', dinner: '19:30' };
const input = (patch: Partial<HomeWidgetInput>): HomeWidgetInput => ({
  now: new Date(2026, 11, 5, 10, 0),
  entries: [],
  hours: () => HOURS,
  nutrition: new Map(),
  kcalGoal: null,
  copy,
  ...patch,
});
const at = (hour: number, minute = 0, day = 5) => new Date(2026, 11, day, hour, minute);

test('the next meal is the first main meal still within an hour of its time', () => {
  const entries = [
    entry('2026-12-05', 'breakfast', 'Porridge'),
    entry('2026-12-05', 'lunch', 'Salade'),
    entry('2026-12-05', 'dinner', 'Pâtes'),
    entry('2026-12-05', 'dinner', 'Tarte'),
  ];
  const [first] = homeWidgetTimeline(input({ entries }));
  assert.equal(first.date.getTime(), at(10).getTime());
  assert.equal(first.props.state, 'ready');
  assert.deepEqual(first.props.next, { label: 'lunch', when: '12:30', dishes: 'Salade', kcal: null });
  // Breakfast stays visible in the day list, but only lunch is marked next.
  assert.deepEqual(first.props.meals.map(meal => [meal.label, meal.next]), [['breakfast', false], ['lunch', true], ['dinner', false]]);
  assert.equal(first.props.meals[2].dishes, 'Pâtes · Tarte');
});

test('the timeline moves to the following meal an hour after each meal time, then to tomorrow', () => {
  const entries = [
    entry('2026-12-05', 'lunch', 'Salade'),
    entry('2026-12-05', 'dinner', 'Pâtes'),
    entry('2026-12-06', 'breakfast', 'Crêpes'),
  ];
  const timeline = homeWidgetTimeline(input({ entries }));
  assert.deepEqual(timeline.map(item => [item.date.getTime(), item.props.next?.dishes ?? null, item.props.dayTitle]), [
    [at(10).getTime(), 'Salade', 'Today'],
    [at(13, 30).getTime(), 'Pâtes', 'Today'],
    [at(20, 30).getTime(), 'Crêpes', 'Today'],
    [at(0, 0, 6).getTime(), 'Crêpes', 'Today'],
    [at(9, 0, 6).getTime(), null, 'Today'],
    [at(0, 0, 7).getTime(), null, 'Today'],
  ]);
  // After dinner, tomorrow's breakfast is announced with its day.
  assert.equal(timeline[2].props.next?.when, 'Tomorrow · 08:00');
  // At midnight tomorrow becomes today: its own meals and hour without a day prefix.
  assert.equal(timeline[3].props.next?.when, '08:00');
  assert.deepEqual(timeline[3].props.meals.map(meal => meal.dishes), ['Crêpes']);
  // Past the data that was read, the widgets ask for a refresh instead of claiming an empty day.
  assert.equal(timeline[5].props.state, 'stale');
  assert.equal(timeline[5].props.emptyText, 'Open the app to refresh');
  assert.deepEqual(timeline[5].props.meals, []);
});

test('per-weekday meal hours decide when each day moves on', () => {
  const entries = [entry('2026-12-06', 'lunch', 'Rôti')];
  const hours = (date: string) => (date === '2026-12-06' ? { ...HOURS, lunch: '13:15' } : HOURS);
  const timeline = homeWidgetTimeline(input({ entries, hours }));
  assert.equal(timeline[0].props.next?.when, 'Tomorrow · 13:15');
  assert.ok(timeline.some(item => item.date.getTime() === at(14, 15, 6).getTime()));
});

test('snacks and legacy courses are listed without becoming the next meal', () => {
  const entries = [
    entry('2026-12-05', 'snack', 'Yaourt'),
    entry('2026-12-05', 'dessert', 'Mousse'),
    entry('2026-12-05', 'dinner', null, 'Restes'),
  ];
  const [first] = homeWidgetTimeline(input({ entries }));
  assert.deepEqual(first.props.meals.map(meal => [meal.label, meal.time, meal.dishes]), [
    ['dinner', '19:30', 'Restes'], ['snack', null, 'Yaourt'], ['dessert', null, 'Mousse'],
  ]);
  assert.equal(first.props.next?.label, 'dinner');
});

test('calories left compare the goal with every dish planned today', () => {
  const entries = [entry('2026-12-05', 'lunch', 'Salade'), entry('2026-12-05', 'dinner', 'Pâtes')];
  const nutrition = kcal(['Salade', '450 kcal'], ['Pâtes', '700']);
  const [first] = homeWidgetTimeline(input({ entries, nutrition, kcalGoal: 2000 }));
  assert.deepEqual(first.props.calories, {
    goal: 2000, planned: 1150, progress: 0.575, over: false,
    remainingText: '850 kcal left', plannedText: '1150 / 2000 kcal planned', missingText: null,
  });
  assert.equal(first.props.meals[0].kcal, '450 kcal');
});

test('a dish without kcal makes the remainder an upper bound, never a met goal', () => {
  const entries = [entry('2026-12-05', 'lunch', 'Salade'), entry('2026-12-05', 'dinner', 'Mystère'), entry('2026-12-05', 'snack', null, 'Fruit')];
  const nutrition = kcal(['Salade', '450'], ['Mystère', null]);
  const [first] = homeWidgetTimeline(input({ entries, nutrition, kcalGoal: 2000 }));
  assert.equal(first.props.calories?.remainingText, 'at most 1550 kcal left');
  assert.equal(first.props.calories?.missingText, '2 without kcal');
  assert.equal(first.props.meals.find(meal => meal.label === 'dinner')?.kcal, null);
});

test('a recipe whose nutrition could not be read counts as missing', () => {
  const entries = [entry('2026-12-05', 'lunch', 'Salade')];
  const [first] = homeWidgetTimeline(input({ entries, nutrition: new Map([['r-Salade@1', 'failed']]), kcalGoal: 1800 }));
  assert.equal(first.props.calories?.remainingText, 'at most 1800 kcal left');
  assert.equal(first.props.calories?.missingText, '1 without kcal');
});

test('a sum already above the goal is reported as over even when partial', () => {
  const entries = [entry('2026-12-05', 'lunch', 'Raclette'), entry('2026-12-05', 'dinner', null, 'Pizza')];
  const [first] = homeWidgetTimeline(input({ entries, nutrition: kcal(['Raclette', '2300']), kcalGoal: 2000 }));
  assert.equal(first.props.calories?.remainingText, '300 kcal over');
  assert.equal(first.props.calories?.over, true);
  assert.equal(first.props.calories?.progress, 1);
});

test('an empty day leaves the whole goal; no goal shows no calories', () => {
  const [withGoal] = homeWidgetTimeline(input({ kcalGoal: 2200 }));
  assert.equal(withGoal.props.calories?.remainingText, '2200 kcal left');
  assert.equal(withGoal.props.calories?.missingText, null);
  assert.equal(withGoal.props.emptyText, 'Nothing planned');
  assert.equal(withGoal.props.next, null);
  const [withoutGoal] = homeWidgetTimeline(input({}));
  assert.equal(withoutGoal.props.calories, null);
  assert.equal(withoutGoal.props.noGoalText, 'No calorie goal');
});

test('the medium list starts at the next meal and counts what it leaves out', () => {
  const entries = [
    entry('2026-12-05', 'breakfast', 'Porridge'),
    entry('2026-12-05', 'lunch', 'Salade'),
    entry('2026-12-05', 'dinner', 'Pâtes'),
    entry('2026-12-05', 'snack', 'Yaourt'),
    entry('2026-12-05', 'drink', 'Thé'),
  ];
  const [first] = homeWidgetTimeline(input({ entries }));
  assert.deepEqual(first.props.shortMeals.map(meal => meal.dishes), ['Salade', 'Pâtes', 'Yaourt']);
  assert.equal(first.props.shortMore, '+2');
  assert.equal(first.props.meals.length, 5);
  assert.equal(first.props.more, null);
});

test('meals of other days and the signed-out state never leak into today', () => {
  const entries = [entry('2026-12-04', 'dinner', 'Hier'), entry('2026-12-05', 'lunch', 'Salade')];
  const [first] = homeWidgetTimeline(input({ entries }));
  assert.deepEqual(first.props.meals.map(meal => meal.dishes), ['Salade']);
  const out = signedOutWidgetProps(copy);
  assert.equal(out.state, 'signedOut');
  assert.equal(out.emptyText, 'Signed out');
  assert.equal(out.next, null);
  assert.equal(out.calories, null);
});

test('a late meal stays next until an hour after its time, across midnight', () => {
  const entries = [entry('2026-12-05', 'dinner', 'Fondue'), entry('2026-12-06', 'lunch', 'Soupe')];
  const hours = (date: string) => (date === '2026-12-05' ? { ...HOURS, dinner: '23:30' } : HOURS);
  const timeline = homeWidgetTimeline(input({ entries, hours, now: at(23, 45) }));
  const midnight = timeline.find(item => item.date.getTime() === at(0, 0, 6).getTime());
  assert.deepEqual(midnight?.props.next, { label: 'dinner', when: '23:30', dishes: 'Fondue', kcal: null });
  // The new day lists its own meals; last night's dinner is not marked in them.
  assert.deepEqual(midnight?.props.meals.map(meal => [meal.dishes, meal.next]), [['Soupe', false]]);
  const after = timeline.find(item => item.date.getTime() === at(0, 30, 6).getTime());
  assert.equal(after?.props.next?.dishes, 'Soupe');
});

test('stored widget props carry no null: WidgetKit storage only takes property-list values', () => {
  const [first] = homeWidgetTimeline(input({ entries: [entry('2026-12-05', 'snack', 'Yaourt')] }));
  const stored = withoutNulls(first.props);
  assert.equal(JSON.stringify(stored).includes('null'), false);
  assert.equal('next' in stored, false);
  assert.equal(stored.meals[0].time, undefined);
  assert.equal(stored.meals[0].dishes, 'Yaourt');
  assert.deepEqual(withoutNulls(placeholderWidgetProps(copy)).meals, []);
  assert.equal(placeholderWidgetProps(copy).emptyText, 'Open the app to refresh');
});

test('a meal planned as a double portion counts twice in the widgets', () => {
  const lunch = entry('2026-12-05', 'lunch', 'Salade');
  const dinner = entry('2026-12-05', 'dinner', 'Pâtes');
  const nutrition = kcal(['Salade', '450 kcal'], ['Pâtes', '700']);
  const [first] = homeWidgetTimeline(input({ entries: [lunch, dinner], nutrition, kcalGoal: 2000,
    portions: { [String(dinner.id)]: { portions: 2, date: '2026-12-05' } } }));
  assert.equal(first.props.calories?.planned, 1850);
  assert.equal(first.props.meals.find(meal => meal.label === 'dinner')?.kcal, '1400 kcal');
});
