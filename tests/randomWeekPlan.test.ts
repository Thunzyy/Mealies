import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomPlanDates, editWeekProposal, randomWeekPlan, saveRandomWeek, weekMealSlots, weekMealKey, weekProposalKey, type WeekSnackSlot } from '../src/lib/randomWeekPlan';
import type { CreateMealPlanEntry, MealPlanEntry, RecipeSummary } from '../src/types';

const monday = new Date('2026-10-19T12:00:00');
const planAtMonday: typeof randomWeekPlan = (start, existing, recipes, random, excluded, today = monday, snacks, choices) =>
  randomWeekPlan(start, existing, recipes, random, excluded, today, snacks, choices);
const slotsAtMonday: typeof weekMealSlots = (start, today = monday, snacks) => weekMealSlots(start, today, snacks);
const saveAtMonday: typeof saveRandomWeek = (proposals, existing, create, onSaved, isActive, today = () => monday) =>
  saveRandomWeek(proposals, existing, create, onSaved, isActive, today);

const recipes: RecipeSummary[] = Array.from({ length: 25 }, (_, i) => ({
  id: `recipe-${i}`, name: `Synthetic recipe ${i}`, slug: `recipe-${i}`, userId: 'test', groupId: 'test', tags: [], recipeCategory: ['breakfast', 'lunch', 'dinner'].map(name => ({ name, slug: name })),
}));
const entry = (date: string, entryType: MealPlanEntry['entryType']): MealPlanEntry => ({
  id: 1, date, entryType, title: 'Existing note', groupId: 'test', householdId: 'test', userId: 'test',
});

test('inclusive custom ranges cross week, month and year boundaries without past dates', () => {
  assert.deepEqual(randomPlanDates('2026-10-26', new Date('2026-10-30T12:00:00'), '2026-11-02'),
    ['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02']);
  assert.deepEqual(randomPlanDates('2026-12-28', new Date('2026-12-31T12:00:00'), '2027-01-02'),
    ['2026-12-31', '2027-01-01', '2027-01-02']);
  assert.deepEqual(randomPlanDates('2026-10-26', monday, '2026-10-27'), ['2026-10-26', '2026-10-27']);
  assert.deepEqual(randomPlanDates('2026-10-19', monday, '2026-10-18'), []);
  assert.equal(randomPlanDates('2026-10-19', monday, '2026-10-26').length, 8, 'DST Sunday is one civil day');
});

test('custom end bounds generation, manual choices and repeated snacks while preserving occupied meals', () => {
  const snacks: WeekSnackSlot[] = [
    { date: '2026-10-25', entryType: 'snack', snackId: 'a' },
    { date: '2026-10-25', entryType: 'snack', snackId: 'b' },
    { date: '2026-10-27', entryType: 'snack', snackId: 'outside' },
  ];
  const choices = [
    { date: '2026-10-26', entryType: 'lunch' as const, recipe: recipes[0], manual: true },
    { date: '2026-10-27', entryType: 'dinner' as const, recipe: recipes[1], manual: true },
  ];
  const plan = randomWeekPlan('2026-10-19', [entry('2026-10-26', 'breakfast')], recipes, () => 0,
    [], new Date('2026-10-25T12:00:00'), snacks, choices, '2026-10-26');
  assert.equal(plan.length, 7);
  assert.equal(plan.filter(item => item.entryType === 'snack').length, 2);
  assert.ok(plan.includes(choices[0]));
  assert.ok(plan.every(item => item.date >= '2026-10-25' && item.date <= '2026-10-26'));
  assert.ok(!plan.some(item => item.date === '2026-10-26' && item.entryType === 'breakfast'));
});

test('one preview covers all 21 main meals of the chosen week, across DST, without changing inputs', () => {
  const before = structuredClone(recipes);
  const plan = planAtMonday('2026-10-19', [], recipes);
  assert.equal(plan.length, 21);
  assert.deepEqual([...new Set(plan.map(p => p.date))], ['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25']);
  assert.equal(new Set(plan.map(p => p.recipe.id)).size, 21);
  for (const date of new Set(plan.map(p => p.date))) assert.deepEqual(plan.filter(p => p.date === date).map(p => p.entryType), ['breakfast', 'lunch', 'dinner']);
  assert.deepEqual(recipes, before);
});
test('occupied meals including notes are preserved, optional snacks and legacy courses are never assigned', () => {
  const existing = [entry('2026-10-19', 'breakfast'), entry('2026-10-20', 'lunch'), entry('2026-10-21', 'side'), entry('2026-10-22', 'snack')];
  const before = structuredClone(existing);
  const plan = planAtMonday('2026-10-19', existing, recipes);
  assert.equal(plan.length, 19);
  assert.ok(!plan.some(p => p.date === '2026-10-19' && p.entryType === 'breakfast'));
  assert.ok(plan.some(p => p.date === '2026-10-21' && p.entryType === 'lunch'));
  assert.deepEqual(existing, before);
});
test('small libraries are reused only after exhausting unique recipes; duplicate IDs do not bias the pool', () => {
  const plan = planAtMonday('2026-10-19', [], [recipes[0], recipes[0], recipes[1]]);
  for (const type of ['breakfast', 'lunch', 'dinner']) {
    const meals = plan.filter(item => item.entryType === type);
    for (let i = 0; i < 6; i += 2) assert.equal(new Set(meals.slice(i, i + 2).map(p => p.recipe.id)).size, 2);
  }
  assert.equal(plan.length, 21);
  assert.deepEqual(planAtMonday('2026-10-19', [], []), []);
});
test('a full week produces no proposals', () => {
  const full = planAtMonday('2026-10-19', [], recipes).map(p => entry(p.date, p.entryType));
  assert.deepEqual(planAtMonday('2026-10-19', full, recipes), []);
});

test('draft edits target an exact day and meal even when the same recipe is repeated', async () => {
  const original = planAtMonday('2026-10-19', [], [recipes[0]]);
  const before = structuredClone(original);
  const replaced = editWeekProposal(original, '2026-10-20:lunch', recipes[1]);
  assert.equal(replaced.length, 21);
  assert.equal(replaced[4].recipe.id, recipes[1].id);
  assert.ok(replaced.every((item, i) => i === 4 || item === original[i]));
  const removed = editWeekProposal(replaced, '2026-10-21:dinner', null);
  assert.equal(removed.length, 20);
  assert.equal(removed.filter(item => item.entryType === 'dinner').length, 6);
  assert.deepEqual(original, before);
  assert.deepEqual(editWeekProposal(removed, '2026-11-01:lunch', recipes[2]), removed);
  const none = removed.reduce((draft, item) => editWeekProposal(draft, weekMealKey(item.date, item.entryType), null), removed);
  assert.deepEqual(none, []);
  await saveAtMonday(none, [], async () => assert.fail('An empty edited draft must not write'), () => {});
});

test('custom week skips breakfasts and individually skipped lunches/dinners on exact civil dates', async () => {
  const slots = slotsAtMonday('2026-10-19');
  assert.equal(slots.length, 21);
  const excluded = slots.filter(slot => slot.entryType === 'breakfast')
    .map(slot => weekMealKey(slot.date, slot.entryType));
  excluded.push('2026-10-21:lunch', '2026-10-23:dinner');
  const before = [...excluded];
  const plan = planAtMonday('2026-10-19', [], recipes, Math.random, excluded);
  assert.equal(plan.length, 12);
  assert.ok(plan.every(p => !excluded.includes(weekMealKey(p.date, p.entryType))));
  assert.ok(plan.some(p => p.date === '2026-10-20' && p.entryType === 'lunch'));
  assert.ok(plan.some(p => p.date === '2026-10-24' && p.entryType === 'dinner'));
  const writes: CreateMealPlanEntry[] = [];
  await saveAtMonday(plan, [], async payload => { writes.push(payload); }, () => {});
  assert.equal(writes.length, 12);
  assert.ok(writes.every(p => !excluded.includes(weekMealKey(p.date, p.entryType))));
  assert.deepEqual(excluded, before);
});

test('all deselected means no proposals and no writes; whole week restores all 21', async () => {
  const excluded = slotsAtMonday('2026-10-19').map(slot => weekMealKey(slot.date, slot.entryType));
  const plan = planAtMonday('2026-10-19', [], recipes, Math.random, excluded);
  assert.deepEqual(plan, []);
  await saveAtMonday(plan, [], async () => assert.fail('No skipped meals may be written'), () => {});
  assert.equal(planAtMonday('2026-10-19', [], recipes).length, 21);
});
test('confirmation adds all free meals sequentially, preserving exact dates, meal types and recipe IDs', async () => {
  const plan = planAtMonday('2026-10-19', [], recipes);
  const writes: CreateMealPlanEntry[] = [];
  let activeWrites = 0;
  let confirmed = 0;
  await saveAtMonday(plan, [], async payload => {
    assert.equal(++activeWrites, 1);
    await Promise.resolve();
    writes.push(payload); activeWrites--;
  }, () => confirmed++);
  assert.deepEqual(writes, plan.map(p => ({ date: p.date, entryType: p.entryType, recipeId: p.recipe.id })));
  assert.equal(confirmed, 21);
});
test('fresh occupancy wins over preview and duplicate proposal slots cannot create twice', async () => {
  const plan = planAtMonday('2026-10-19', [], recipes);
  const writes: CreateMealPlanEntry[] = [];
  await saveAtMonday([...plan, plan[1]], [entry(plan[0].date, plan[0].entryType)], async p => { writes.push(p); }, () => {});
  assert.equal(writes.length, 20);
  assert.ok(!writes.some(p => p.date === plan[0].date && p.entryType === plan[0].entryType));
});
test('ambiguous failure stops the batch and never retries or rolls back confirmed meals', async () => {
  const plan = planAtMonday('2026-10-19', [], recipes);
  let attempts = 0, confirmed = 0;
  await assert.rejects(saveAtMonday(plan, [], async () => {
    if (++attempts === 3) throw new Error('Synthetic connection lost after request');
  }, () => confirmed++), /connection lost/);
  assert.equal(attempts, 3); assert.equal(confirmed, 2);
});
test('leaving the screen stops subsequent writes without retrying the pending write', async () => {
  let active = true, writes = 0;
  await saveAtMonday(planAtMonday('2026-10-19', [], recipes), [], async () => { writes++; active = false; }, () => {}, () => active);
  assert.equal(writes, 1);
});

test('Tuesday draws and selectable slots include all of today through Sunday, never Monday', () => {
  const today = new Date('2026-10-20T23:59:59');
  const slots = weekMealSlots('2026-10-19', today);
  const existing = [entry('2026-10-19', 'breakfast')];
  const before = structuredClone(existing);
  const plan = randomWeekPlan('2026-10-19', existing, recipes, Math.random, [], today);
  assert.equal(slots.length, 18);
  assert.deepEqual(plan.map(item => weekMealKey(item.date, item.entryType)), slots.map(item => weekMealKey(item.date, item.entryType)));
  assert.deepEqual(plan.filter(item => item.date === '2026-10-20').map(item => item.entryType), ['breakfast', 'lunch', 'dinner']);
  assert.deepEqual(existing, before, 'Past entries are preserved without reassignment');
});

test('Sunday keeps three meals, future weeks keep seven days, and fully past weeks produce nothing', () => {
  const today = new Date('2026-10-25T12:00:00');
  for (const [start, count] of [['2026-10-19', 3], ['2026-10-26', 21], ['2026-10-12', 0]] as const) {
    assert.equal(weekMealSlots(start, today).length, count);
    assert.equal(randomWeekPlan(start, [], recipes, Math.random, [], today).length, count);
  }
});

test('custom selection and redraw apply the same current-day cutoff', () => {
  const today = new Date('2026-10-20T08:00:00');
  const excluded = ['2026-10-19:lunch', '2026-10-20:breakfast', '2026-10-22:dinner'];
  const selected = weekMealSlots('2026-10-19', today).filter(item => !excluded.includes(weekMealKey(item.date, item.entryType)));
  for (let draw = 0; draw < 2; draw++) {
    const plan = randomWeekPlan('2026-10-19', [], recipes, Math.random, excluded, today);
    assert.equal(plan.length, 16);
    assert.deepEqual(plan.map(item => weekMealKey(item.date, item.entryType)), selected.map(item => weekMealKey(item.date, item.entryType)));
  }
});

test('a saved draft skips dates that became past after midnight without touching existing meals', async () => {
  const draft = planAtMonday('2026-10-19', [], recipes);
  const existing = [entry('2026-10-19', 'breakfast'), entry('2026-10-20', 'lunch')];
  const before = structuredClone(existing);
  const writes: CreateMealPlanEntry[] = [];
  await saveRandomWeek(draft, existing, async data => { writes.push(data); }, () => {}, undefined, () => new Date('2026-10-20T00:00:00'));
  assert.equal(writes.length, 17);
  assert.ok(writes.every(item => item.date >= '2026-10-20'));
  assert.deepEqual(existing, before);
  await saveRandomWeek(draft, [], async () => assert.fail('An entirely past draft cannot write'), () => {}, undefined, () => new Date('2026-10-26T00:00:00'));
});

test('crossing midnight during submission skips remaining old-day meals while keeping confirmed writes', async () => {
  let now = new Date('2026-10-19T23:59:59');
  const writes: CreateMealPlanEntry[] = [];
  let saved = 0;
  await saveRandomWeek(planAtMonday('2026-10-19', [], recipes), [], async data => {
    writes.push(data);
    now = new Date('2026-10-20T00:00:01');
  }, () => { saved++; }, undefined, () => now);
  assert.equal(writes.length, 19);
  assert.equal(saved, 19);
  assert.deepEqual(writes.filter(item => item.date === '2026-10-19').map(item => item.entryType), ['breakfast']);
  assert.equal(writes.filter(item => item.date === '2026-10-20').length, 3);
});

test('the cutoff follows the local civil day in timezones ahead of and behind UTC', () => {
  for (const [timezone, hour] of [['Pacific/Kiritimati', 0], ['America/Los_Angeles', 23]] as const) {
    const code = `
      import { weekMealSlots } from './src/lib/randomWeekPlan.ts';
      const slots = weekMealSlots('2026-10-19', new Date(2026, 9, 20, ${hour}, 30));
      console.log(JSON.stringify({ count: slots.length, first: slots[0].date, last: slots.at(-1).date }));
    `;
    const result = execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code], {
      env: { ...process.env, TZ: timezone }, encoding: 'utf8',
    });
    assert.deepEqual(JSON.parse(result), { count: 18, first: '2026-10-20', last: '2026-10-25' });
  }
});

const snackSlot = (date: string, snackId: string): WeekSnackSlot => ({ date, entryType: 'snack', snackId });

test('only explicitly requested snacks in the selected week and current/future days are generated', () => {
  const today = new Date('2026-10-20T12:00:00');
  const snacks = [snackSlot('2026-10-19', 'past'), snackSlot('2026-10-20', 'one'), snackSlot('2026-10-20', 'two'),
    snackSlot('2026-10-20', 'one'), snackSlot('2026-10-26', 'outside')];
  const before = structuredClone(snacks);
  const slots = weekMealSlots('2026-10-19', today, snacks);
  assert.equal(slots.length, 20);
  assert.deepEqual(slots.filter(slot => slot.entryType === 'snack'), snacks.slice(1, 3));
  const plan = randomWeekPlan('2026-10-19', [entry('2026-10-20', 'snack'), entry('2026-10-20', 'lunch')], recipes,
    Math.random, [], today, snacks);
  assert.equal(plan.length, 19);
  assert.equal(plan.filter(item => item.entryType === 'snack').length, 2);
  assert.ok(!plan.some(item => item.date === '2026-10-20' && item.entryType === 'lunch'));
  assert.deepEqual(snacks, before);
});

test('snack edits and exclusions target one draft identity, even with a repeated recipe', () => {
  const snacks = [snackSlot('2026-10-20', 'one'), snackSlot('2026-10-20', 'two')];
  const plan = planAtMonday('2026-10-19', [], [recipes[0]], Math.random, [], monday, snacks);
  const firstKey = weekProposalKey(snacks[0]);
  const secondKey = weekProposalKey(snacks[1]);
  const edited = editWeekProposal(plan, firstKey, recipes[1]);
  assert.equal(edited.find(item => weekProposalKey(item) === firstKey)?.recipe.id, recipes[1].id);
  assert.equal(edited.find(item => weekProposalKey(item) === secondKey)?.recipe.id, recipes[0].id);
  const removed = editWeekProposal(edited, firstKey, null);
  assert.equal(removed.filter(item => item.entryType === 'snack').length, 1);
  assert.ok(removed.some(item => weekProposalKey(item) === secondKey));
  const excluded = planAtMonday('2026-10-19', [], recipes, Math.random, [firstKey], monday, snacks);
  assert.deepEqual(excluded.filter(item => item.entryType === 'snack').map(weekProposalKey), [secondKey]);
});

test('confirmation preserves existing snacks and writes distinct requested snacks once each', async () => {
  const snacks = [snackSlot('2026-10-19', 'past'), snackSlot('2026-10-20', 'one'), snackSlot('2026-10-20', 'two')];
  const draft = snacks.map(slot => ({ ...slot, recipe: recipes[0] }));
  const writes: CreateMealPlanEntry[] = [];
  await saveRandomWeek([...draft, draft[1]], [entry('2026-10-20', 'snack')], async payload => { writes.push(payload); },
    () => {}, undefined, () => new Date('2026-10-20T12:00:00'));
  assert.equal(writes.length, 2);
  assert.ok(writes.every(item => item.date === '2026-10-20' && item.entryType === 'snack'));
  let attempts = 0;
  await assert.rejects(saveAtMonday(draft, [], async () => { if (++attempts === 2) throw new Error('Ambiguous snack failure'); }, () => {}), /Ambiguous snack failure/);
  assert.equal(attempts, 2);
});

test('random draws preserve explicit choices, respecting occupancy, selection and past-day boundaries', () => {
  const snacks = [snackSlot('2026-10-20', 'one'), snackSlot('2026-10-20', 'two')];
  const choices = [
    { date: '2026-10-19', entryType: 'breakfast' as const, recipe: recipes[0], manual: true },
    { date: '2026-10-20', entryType: 'lunch' as const, recipe: recipes[1], manual: true },
    { date: '2026-10-20', entryType: 'dinner' as const, recipe: recipes[2], manual: true },
    ...snacks.map(slot => ({ ...slot, recipe: recipes[3], manual: true })),
  ];
  const today = new Date('2026-10-20T12:00:00');
  const drawn = randomWeekPlan('2026-10-19', [entry('2026-10-20', 'lunch')], recipes, Math.random, [], today, snacks, [...choices, choices[3]]);
  assert.equal(drawn.length, 19);
  assert.equal(drawn.filter(item => item.manual).length, 3);
  assert.equal(drawn.find(item => item.date === '2026-10-20' && item.entryType === 'dinner')?.recipe.id, recipes[2].id);
  assert.ok(drawn.every(item => item.date >= '2026-10-20'));
  assert.equal(drawn.filter(item => item.entryType === 'snack').length, 2);
  const excluded = randomWeekPlan('2026-10-19', [], [], Math.random, ['2026-10-20:dinner'], today, snacks, choices);
  assert.equal(excluded.length, 3, 'Manual lunch and both snacks survive an empty random library');
  assert.ok(!excluded.some(item => item.date === '2026-10-20' && item.entryType === 'dinner'));
});
