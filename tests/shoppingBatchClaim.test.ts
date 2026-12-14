import test from 'node:test';
import assert from 'node:assert/strict';
import type { ShoppingListItem } from '../src/types';
import {
  buildShoppingAddedExtras, buildShoppingAssignmentMutation, claimSelectedShoppingItems,
  readShoppingCollaboration, ShoppingCollaborationError, SHOPPING_COLLABORATION_KEY,
  type ShoppingCollaborationTransport,
} from '../src/lib/shoppingCollaboration';

const me = { id: 'synthetic-me', name: 'Moi' };
const other = { id: 'synthetic-other', name: 'Autre' };
const rows = () => ['rice', 'apples', 'milk'].map((id, position): ShoppingListItem => ({
  id, shoppingListId: 'synthetic-list', note: id, position, checked: false, quantity: 1,
  extras: buildShoppingAddedExtras(other, { foreign: 'retained' }),
}));
function store(initial = rows()) {
  let items = structuredClone(initial);
  const reads: string[] = [];
  const writes: ShoppingListItem[] = [];
  const transport: ShoppingCollaborationTransport = {
    readList: async id => { reads.push(id); return { listItems: structuredClone(items) }; },
    update: async payload => {
      writes.push(structuredClone(payload));
      items = items.map(item => item.id === payload.id ? structuredClone(payload) : item);
      return { createdItems: [], updatedItems: [structuredClone(payload)], deletedItems: [] };
    },
  };
  return { reads, writes, transport, get items() { return items; }, setItems(next: ShoppingListItem[]) { items = next; } };
}

test('batch claims unique articles sequentially, preserving author, extras and basket state', async () => {
  const shared = store();
  const snapshots = rows();
  const result = await claimSelectedShoppingItems([snapshots[0], snapshots[0], snapshots[1]], me, shared.transport);
  assert.deepEqual(result, { completedIds: ['rice', 'apples'], remainingIds: [], error: null });
  assert.deepEqual(shared.writes.map(item => item.id), ['rice', 'apples']);
  assert.equal(shared.reads.length, 2);
  for (const item of shared.items.slice(0, 2)) {
    assert.equal(item.checked, false);
    assert.deepEqual(readShoppingCollaboration(item).assignedTo, me);
    assert.deepEqual(readShoppingCollaboration(item).addedBy, [other]);
    assert.equal(item.extras?.foreign, 'retained');
  }
});

test('intervening choice stops the lot after acknowledged successes without attempting later rows', async () => {
  const shared = store();
  const originalUpdate = shared.transport.update;
  shared.transport.update = async payload => {
    const result = await originalUpdate(payload);
    shared.setItems(shared.items.map(item => item.id === 'apples' ? buildShoppingAssignmentMutation(item, other) : item));
    return result;
  };
  const result = await claimSelectedShoppingItems(rows(), me, shared.transport);
  assert.deepEqual(result.completedIds, ['rice']);
  assert.deepEqual(result.remainingIds, ['apples', 'milk']);
  assert.ok(result.error instanceof ShoppingCollaborationError);
  assert.equal(result.error.code, 'conflict');
  assert.deepEqual(shared.writes.map(item => item.id), ['rice']);
  assert.equal(shared.reads.length, 2);
});

test('a lost response after a possible second write stops without rollback or replay', async () => {
  const shared = store();
  const update = shared.transport.update;
  shared.transport.update = async payload => {
    const result = await update(payload);
    if (payload.id === 'apples') throw new Error('Response lost');
    return result;
  };
  const result = await claimSelectedShoppingItems(rows(), me, shared.transport);
  assert.deepEqual(result.completedIds, ['rice']);
  assert.deepEqual(result.remainingIds, ['apples', 'milk']);
  assert.ok(result.error instanceof ShoppingCollaborationError);
  assert.equal(result.error.code, 'ambiguous');
  assert.deepEqual(shared.writes.map(item => item.id), ['rice', 'apples']);
  assert.equal(shared.reads.length, 2);
  assert.deepEqual(readShoppingCollaboration(shared.items[1]).assignedTo, me);
  assert.equal(readShoppingCollaboration(shared.items[2]).assignedTo, null);
});

test('leaving the selection while reading prevents the first write', async () => {
  const shared = store();
  let active = true;
  const read = shared.transport.readList;
  shared.transport.readList = async id => { const result = await read(id); active = false; return result; };
  const result = await claimSelectedShoppingItems(rows(), me, shared.transport, () => active);
  assert.deepEqual(result.completedIds, []);
  assert.deepEqual(result.remainingIds, ['rice', 'apples', 'milk']);
  assert.equal(shared.writes.length, 0);
});

test('an acknowledged write stays confirmed after leaving, but the next item never starts', async () => {
  const shared = store();
  let active = true;
  const update = shared.transport.update;
  shared.transport.update = async payload => { const result = await update(payload); active = false; return result; };
  const result = await claimSelectedShoppingItems(rows(), me, shared.transport, () => active);
  assert.deepEqual(result.completedIds, ['rice']);
  assert.deepEqual(result.remainingIds, ['apples', 'milk']);
  assert.equal(shared.reads.length, 1);
  assert.equal(shared.writes.length, 1);
  const single = store();
  active = true;
  single.transport.update = async payload => { active = false; return { createdItems: [], updatedItems: [payload], deletedItems: [] }; };
  const last = await claimSelectedShoppingItems(rows().slice(0, 1), me, single.transport, () => active);
  assert.deepEqual(last, { completedIds: ['rice'], remainingIds: [], error: null });
});

test('the next read preserves changes made to later items while earlier items are being claimed', async () => {
  const shared = store();
  const update = shared.transport.update;
  shared.transport.update = async payload => {
    const result = await update(payload);
    if (payload.id === 'rice') shared.setItems(shared.items.map(item => item.id === 'apples'
      ? { ...item, quantity: 12, labelId: 'fruit', extras: { ...item.extras, foreign: 'latest' } } : item));
    return result;
  };
  await claimSelectedShoppingItems(rows().slice(0, 2), me, shared.transport);
  assert.equal(shared.writes[1].quantity, 12);
  assert.equal(shared.writes[1].labelId, 'fruit');
  assert.equal(shared.writes[1].extras?.foreign, 'latest');
});

test('empty and mixed-list lots never write; owned or unsupported selected rows are not assumed free', async () => {
  const shared = store();
  assert.deepEqual(await claimSelectedShoppingItems([], me, shared.transport), { completedIds: [], remainingIds: [], error: null });
  const mixed = rows();
  mixed[1] = { ...mixed[1], shoppingListId: 'another-list' };
  assert.ok((await claimSelectedShoppingItems(mixed, me, shared.transport)).error);
  assert.ok((await claimSelectedShoppingItems([rows()[0], { ...rows()[0], shoppingListId: 'another-list' }], me, shared.transport)).error);
  assert.equal(shared.reads.length, 0);
  for (const first of [
    buildShoppingAssignmentMutation(rows()[0], other),
    buildShoppingAssignmentMutation(rows()[0], me),
    { ...rows()[0], checked: true },
    { ...rows()[0], extras: { [SHOPPING_COLLABORATION_KEY]: '{"version":2}' } },
  ]) {
    const result = await claimSelectedShoppingItems([first], me, shared.transport);
    assert.deepEqual(result.completedIds, []);
    assert.deepEqual(result.remainingIds, ['rice']);
  }
  assert.equal(shared.writes.length, 0);
});
