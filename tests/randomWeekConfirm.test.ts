import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { editWeekProposal, randomWeekPlan, saveRandomWeek, weekMealKey, weekProposalKey, type WeekProposal } from '../src/lib/randomWeekPlan';
import { isRecipeForMeal } from '../src/lib/mealRecipeEligibility';
import { formatCivilDate } from '../src/lib/civilDate';
import type { CreateMealPlanEntry, MealPlanEntry, RecipeSummary } from '../src/types';

const source = readFileSync('src/components/RandomWeekDialog.tsx', 'utf8');
const confirmSource = source.slice(source.indexOf('  const confirm ='), source.indexOf('  const dateLabel ='));
const recipe: RecipeSummary = { id: 'synthetic', slug: 'synthetic', name: 'Synthetic', tags: [], recipeCategory: ['breakfast', 'lunch', 'dinner'].map(name => ({ name, slug: name })), userId: 'test', groupId: 'test' };

function harness(failWrite = false) {
  const writes: CreateMealPlanEntry[] = [];
  const errors: string[] = [];
  let reads = 0, closed = 0, refreshes = 0, saved = 0;
  const portionWrites: number[] = [];
  let release!: (data: { items: MealPlanEntry[] }) => void;
  let now = new Date('2026-10-19T12:00:00');
  class ClockDate extends Date { constructor() { super(now.getTime()); } }
  const context = {
    inFlight: { current: false }, committed: { current: false }, active: { current: true },
    rangePending: false, proposals: randomWeekPlan('2026-10-19', [], [recipe], Math.random, [], now), weekStart: '2026-10-19', end: '2026-10-25',
    // SAFETY: The harness starts closed; tests assign a slot key to open the chooser.
    editingKey: null as string | null,
    get editing(): WeekProposal | undefined { return this.proposals.find(item => `${item.date}:${item.entryType}` === this.editingKey && item.date >= formatCivilDate(now)); },
    Date: ClockDate, formatCivilDate, setToday: (_value: string) => {},
    setProposals: (value: WeekProposal[]) => { context.proposals = value; },
    setSaving: (_value: boolean) => {}, setSubmitted: (_value: boolean) => {},
    setError: (value: string | null) => { if (value) errors.push(value); },
    setSaved: (update: (count: number) => number) => { saved = update(saved); },
    setPortions: async (changes: readonly { entryId: number }[]) => { portionWrites.push(changes.length); return true; },
    onSaved: () => { refreshes++; }, onClose: () => { closed++; },
    t: (key: string) => key, isRecipeForMeal,
    saveRandomWeek: (...args: Parameters<typeof saveRandomWeek>) => saveRandomWeek(args[0], args[1], args[2], args[3], args[4], () => now),
    api: {
      getMealPlans: () => { reads++; return new Promise<{ items: MealPlanEntry[] }>(resolve => { release = resolve; }); },
      createMealPlan: async (data: CreateMealPlanEntry) => { writes.push(data); if (failWrite && writes.length === 3) throw new Error('Synthetic failure'); },
    },
    confirm: async () => {},
  };
  vm.runInNewContext(ts.transpileModule(confirmSource + '\nglobalThis.confirm = confirm;', {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText, context);
  return { context, writes, errors, setNow: (date: string) => { now = new Date(date); }, release: () => release({ items: [] }), stats: () => ({ reads, closed, refreshes, saved }), portionWrites };
}

test('actual dialog confirmation guards double taps during fresh read and after all 21 writes', async () => {
  const h = harness();
  const first = h.context.confirm();
  await h.context.confirm();
  assert.equal(h.stats().reads, 1); assert.equal(h.writes.length, 0);
  h.release(); await first; await h.context.confirm();
  assert.equal(h.writes.length, 21);
  assert.deepEqual(h.stats(), { reads: 1, closed: 1, refreshes: 1, saved: 21 });
  assert.deepEqual(h.portionWrites, [0], 'Portions are kept once, after the writes (none doubled here)');
});
test('actual dialog locks ambiguous partial submission against retries and refreshes the visible plan', async () => {
  const h = harness(true);
  const first = h.context.confirm(); h.release(); await first;
  await h.context.confirm();
  assert.equal(h.writes.length, 3); assert.equal(h.stats().saved, 2);
  assert.equal(h.stats().closed, 0); assert.equal(h.stats().refreshes, 1);
  assert.deepEqual(h.errors, ['mealPlan.weekPartialError']);
  assert.deepEqual(h.portionWrites, [0], 'A partial week still keeps the portions of the meals written');
});
test('leaving while fresh read is pending never submits the week', async () => {
  const h = harness();
  const first = h.context.confirm(); h.context.active.current = false; h.release(); await first;
  assert.equal(h.writes.length, 0); assert.equal(h.stats().closed, 0);
});

test('confirmation after midnight skips Monday and submits only Tuesday through Sunday', async () => {
  const h = harness();
  h.setNow('2026-10-20T00:00:01');
  const pending = h.context.confirm(); h.release(); await pending;
  assert.equal(h.writes.length, 18);
  assert.ok(h.writes.every(item => item.date >= '2026-10-20'));
  assert.deepEqual(h.stats(), { reads: 1, closed: 1, refreshes: 1, saved: 18 });
});

test('a fully expired draft performs no confirmation reads or writes', async () => {
  const h = harness();
  h.setNow('2026-10-26T00:00:01');
  const pending = h.context.confirm();
  assert.equal(h.stats().reads, 0, 'The expired draft is rejected before any pending read');
  await pending;
  assert.deepEqual(h.stats(), { reads: 0, closed: 0, refreshes: 0, saved: 0 });
  assert.equal(h.writes.length, 0);
  assert.equal(h.context.proposals.length, 0);
});

test('midnight while the confirmation occupancy read is pending still prevents old-day writes', async () => {
  const h = harness();
  const pending = h.context.confirm();
  h.setNow('2026-10-20T00:00:01');
  h.release(); await pending;
  assert.equal(h.writes.length, 18);
  assert.ok(h.writes.every(item => item.date >= '2026-10-20'));
});

test('confirmation uses the edited draft and never submits while the recipe chooser is open', async () => {
  const h = harness();
  const original = h.context.proposals;
  h.context.proposals = editWeekProposal(editWeekProposal(original, '2026-10-19:breakfast', null),
    '2026-10-20:lunch', { ...recipe, id: 'replacement' });
  h.context.editingKey = '2026-10-20:lunch';
  await h.context.confirm();
  assert.equal(h.stats().reads, 0);
  h.context.editingKey = null;
  const pending = h.context.confirm(); h.release(); await pending;
  assert.equal(h.writes.length, 20);
  assert.ok(!h.writes.some(item => item.date === '2026-10-19' && item.entryType === 'breakfast'));
  assert.equal(h.writes.find(item => item.date === '2026-10-20' && item.entryType === 'lunch')?.recipeId, 'replacement');
});

test('actual single-meal handlers preserve other slots, cancel without changing the draft, and lock during submission', () => {
  const handlers = source.slice(source.indexOf('  const cancelEdit ='), source.indexOf('  const confirm ='));
  let draft = randomWeekPlan('2026-10-19', [], [recipe], Math.random, [], new Date('2026-10-19T12:00:00'));
  let editing: string | null = null;
  let removed = false;
  const original = [...draft];
  const context = {
    Keyboard: { dismiss: () => {} }, inFlight: { current: false }, committed: { current: false }, active: { current: true },
    choiceRequest: { current: 0 }, setAddingSlot: () => {}, setLoadingChoices: () => {}, setChoiceError: () => {},
    get proposals() { return draft; }, addingSlot: null, occupied: new Set(), weekMealKey, weekProposalKey, isRecipeForMeal,
    formatCivilDate, Date: class extends Date { constructor() { super('2026-10-19T12:00:00'); } }, setExcluded: () => {},
    setEditingKey: (value: string | null) => { editing = value; },
    setSearch: () => {}, setVisibleRecipes: () => {}, setRemoved: (value: boolean) => { removed = value; },
    setProposals: (update: (previous: typeof draft) => typeof draft) => { draft = update(draft); }, editWeekProposal,
    start: (_key: string) => {}, cancel: () => {}, edit: (_key: string, _recipe: RecipeSummary | null) => {},
  };
  vm.runInNewContext(ts.transpileModule(handlers + '\nglobalThis.start = startEdit; globalThis.cancel = cancelEdit; globalThis.edit = editMeal;', {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText, context);
  context.start('2026-10-20:lunch'); context.cancel();
  assert.equal(editing, null); assert.deepEqual(draft, original);
  context.start('2026-10-20:lunch'); context.edit('2026-10-20:lunch', { ...recipe, id: 'replacement' });
  assert.equal(editing, null); assert.equal(draft.length, 21);
  assert.equal(draft.find(item => item.date === '2026-10-20' && item.entryType === 'lunch')?.recipe.id, 'replacement');
  assert.ok(draft.filter(item => item.date !== '2026-10-20' || item.entryType !== 'lunch').every(item => original.includes(item)));
  context.edit('2026-10-19:breakfast', null);
  assert.equal(removed, true); assert.equal(draft.length, 20);
  const edited = draft;
  context.inFlight.current = true;
  context.start('2026-10-21:dinner'); context.edit('2026-10-21:dinner', null);
  assert.equal(editing, null); assert.equal(draft, edited);
  context.inFlight.current = false; context.committed.current = true;
  context.edit('2026-10-21:dinner', null); assert.equal(draft, edited);
  context.committed.current = false; context.active.current = false;
  context.edit('2026-10-21:dinner', null); assert.equal(draft, edited);
});

test('actual scope and per-day choices invalidate preview without reads or writes; pending submission locks choices', () => {
  const handlerSource = source.slice(source.indexOf('  const resetPreview ='), source.indexOf('  const confirm ='));
  let reset = 0;
  let scope = 'week';
  let excluded: string[] = [];
  const context = {
    generation: { current: 0 }, inFlight: { current: false }, committed: { current: false },
    setProposals: () => { reset++; }, setDrawn: () => {}, setError: () => {}, setEmpty: () => {}, setUnavailable: () => {},
    setScope: (next: string) => { scope = next; },
    setExcluded: (update: (previous: string[]) => string[]) => { excluded = update(excluded); },
    choose: (_mode: string) => {}, toggle: (_key: string) => {},
  };
  vm.runInNewContext(ts.transpileModule(handlerSource + '\nglobalThis.choose = chooseScope; globalThis.toggle = toggleMeal;', {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText, context);
  context.choose('custom');
  context.toggle('2026-10-21:lunch');
  assert.equal(scope, 'custom'); assert.equal(excluded.join(), '2026-10-21:lunch');
  context.toggle('2026-10-21:lunch'); assert.equal(excluded.length, 0);
  context.choose('week'); assert.equal(scope, 'week'); assert.equal(reset, 4);
  context.inFlight.current = true;
  context.choose('custom'); context.toggle('2026-10-23:dinner');
  assert.equal(reset, 4); assert.equal(excluded.length, 0);
  context.inFlight.current = false; context.committed.current = true;
  context.choose('custom'); context.toggle('2026-10-23:dinner');
  assert.equal(reset, 4);
});
