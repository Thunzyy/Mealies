import test from 'node:test';
import assert from 'node:assert/strict';
import { mealSlotOccupied, writeAvailableMealSlot } from '../src/lib/mealPlanSlots';
import type { CreateMealPlanEntry, MealPlanEntry } from '../src/types';
const date = '2026-10-27';
const entry: MealPlanEntry = { id: 1, date, entryType: 'lunch', title: 'Existing', groupId: 'g', householdId: 'h', userId: 'u' };
const draft: CreateMealPlanEntry = { date, entryType: 'lunch', recipeId: 'new' };
const occupied = () => new Error('occupied');

test('occupied main meals include notes, preserve existing IDs and allow other dates and snacks', () => {
  assert.equal(mealSlotOccupied([entry], date, 'lunch'), true);
  assert.equal(mealSlotOccupied([entry], date, 'lunch', 1), false);
  assert.equal(mealSlotOccupied([entry], '2026-10-28', 'lunch'), false);
  assert.equal(mealSlotOccupied([{ ...entry, entryType: 'snack' }], date, 'snack'), false);
});

test('fresh occupied snapshot and read failure both prevent the actual write', async () => {
  let writes = 0;
  const write = async () => { writes++; return entry; };
  await assert.rejects(writeAvailableMealSlot(draft, async () => ({ items: [entry] }), write, occupied), /occupied/);
  await assert.rejects(writeAvailableMealSlot(draft, async () => { throw new Error('read failed'); }, write, occupied), /read failed/);
  assert.equal(writes, 0);
  await writeAvailableMealSlot(draft, async () => ({ items: [] }), write, occupied);
  assert.equal(writes, 1, 'A failed preflight releases the lock for explicit retry');
});

test('concurrent local additions to the same main meal cannot both write', async () => {
  let release!: () => void; let writes = 0;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const first = writeAvailableMealSlot(draft, async () => { await pending; return { items: [] }; }, async () => { writes++; return entry; }, occupied);
  await assert.rejects(writeAvailableMealSlot(draft, async () => ({ items: [] }), async () => { writes++; return entry; }, occupied), /occupied/);
  release(); await first;
  assert.equal(writes, 1);
});

test('moving ignores its own ID but cannot overwrite another meal; snacks bypass the single-meal guard', async () => {
  let writes = 0; let reads = 0;
  const write = async () => { writes++; return entry; };
  await writeAvailableMealSlot(draft, async () => ({ items: [entry] }), write, occupied, 1);
  await assert.rejects(writeAvailableMealSlot(draft, async () => ({ items: [entry, { ...entry, id: 2 }] }), write, occupied, 1), /occupied/);
  await writeAvailableMealSlot({ ...draft, entryType: 'snack' }, async () => { reads++; return { items: [entry] }; }, write, occupied);
  assert.equal(writes, 2); assert.equal(reads, 0);
});
