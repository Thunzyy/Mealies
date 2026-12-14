import assert from 'node:assert/strict';
import test from 'node:test';
import type { HomeWidgetCopy, HomeWidgetEntry } from '../src/lib/homeWidgets';
import { createHomeWidgetSync, type HomeWidgetPorts } from '../src/lib/homeWidgetSync';
import type { MealPlanEntry } from '../src/types';

const copy: HomeWidgetCopy = {
  today: 'today', tomorrow: 'tomorrow', nextHeading: 'nextHeading', caloriesHeading: 'caloriesHeading',
  nothingPlanned: 'nothingPlanned', refresh: 'refresh', signedOut: 'signedOut', noGoal: 'noGoal',
  mealType: type => type, time: hhmm => hhmm, number: value => String(value), kcal: amount => amount,
  left: amount => amount, atMostLeft: amount => amount, over: amount => amount,
  planned: (planned, goal) => `${planned} ${goal}`, missing: count => String(count), more: count => String(count),
  tomorrowAt: time => time,
};

const lunch = (slug: string, id = `id-${slug}`): MealPlanEntry => ({
  id: 1, groupId: 'g', householdId: 'h', userId: 'u', date: '2026-12-05', entryType: 'lunch',
  recipe: { id, userId: 'u', groupId: 'g', slug, name: slug, updatedAt: '1', tags: [], recipeCategory: [] },
});

function ports(patch: Partial<HomeWidgetPorts> = {}) {
  const published: (readonly HomeWidgetEntry[])[] = [];
  const fetched: string[] = [];
  const value: HomeWidgetPorts = {
    now: () => new Date(2026, 11, 5, 10),
    readPlan: async () => [lunch('salade')],
    readHours: async () => () => ({ breakfast: '08:00', lunch: '12:30', dinner: '19:30' }),
    readKcalGoal: async () => 2000,
    fetchRecipe: async slug => { fetched.push(slug); return { id: `id-${slug}`, nutrition: { calories: '500' } }; },
    publish: async timeline => { published.push(timeline); },
    copy: () => copy,
    ...patch,
  };
  return { value, published, fetched };
}

test('a sync reads today and tomorrow and publishes the timeline with Mealie kcal', async () => {
  let range: string[] = [];
  const { value, published } = ports({ readPlan: async (start, end) => { range = [start, end]; return [lunch('salade')]; } });
  await createHomeWidgetSync(value).sync();
  assert.deepEqual(range, ['2026-12-05', '2026-12-06']);
  assert.equal(published.length, 1);
  assert.equal(published[0][0].props.calories?.planned, 500);
});

test('recipe nutrition is read once per version across syncs', async () => {
  const { value, fetched } = ports();
  const sync = createHomeWidgetSync(value);
  await sync.sync();
  await sync.sync();
  assert.deepEqual(fetched, ['salade']);
});

test('a slug now naming another recipe or a failed read is not counted, and is retried', async () => {
  let calls = 0;
  const { value, published } = ports({ fetchRecipe: async () => { calls += 1; if (calls === 1) throw new Error('offline'); return { id: 'other' }; } });
  const sync = createHomeWidgetSync(value);
  await sync.sync();
  await sync.sync();
  assert.equal(calls, 2);
  assert.equal(published[1][0].props.calories?.missingText, '1');
});

test('a failed plan read keeps the previous widgets', async () => {
  const { value, published } = ports({ readPlan: async () => { throw new Error('offline'); } });
  await createHomeWidgetSync(value).sync();
  assert.equal(published.length, 0);
});

test('requests during a run trigger exactly one more run', async () => {
  let reads = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const { value } = ports({ readPlan: async () => { reads += 1; if (reads === 1) await gate; return []; } });
  const sync = createHomeWidgetSync(value);
  const first = sync.sync();
  void sync.sync();
  void sync.sync();
  release();
  await first;
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(reads, 2);
});

test('sign-out drops the running sync and shows the signed-out state', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const { value, published } = ports({ readPlan: async () => { await gate; return [lunch('salade')]; } });
  const sync = createHomeWidgetSync(value);
  void sync.sync();
  const stopped = sync.stop();
  release();
  await stopped;
  assert.equal(published.length, 1);
  assert.equal(published[0][0].props.state, 'signedOut');
});

test('a new session started during sign-out keeps its widgets', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let reads = 0;
  const { value, published } = ports({ readPlan: async () => { reads += 1; if (reads === 1) await gate; return []; } });
  const sync = createHomeWidgetSync(value);
  void sync.sync();
  const stopped = sync.stop();
  const next = sync.sync();
  release();
  await stopped;
  await next;
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(published.every(timeline => timeline[0].props.state !== 'signedOut'));
  assert.equal(published.at(-1)?.[0].props.state, 'ready');
});
