import test from 'node:test';
import assert from 'node:assert/strict';
import type { ShoppingListItem, ShoppingListItemsCollection } from '../src/types';
import {
  buildShoppingAddedExtras, buildShoppingAssignmentMutation, buildShoppingCheckedMutation,
  readShoppingCollaboration, ShoppingCollaborationError, updateShoppingQuantity,
  type ShoppingCollaborationTransport,
} from '../src/lib/shoppingCollaboration';
import { parseShoppingQuantity } from '../src/lib/shoppingPresentation';

const author = { id: 'synthetic-author', name: 'Synthetic author' };
const collector = { id: 'synthetic-collector', name: 'Synthetic collector' };
const item = (overrides: Partial<ShoppingListItem> = {}): ShoppingListItem => ({
  id: 'rice', shoppingListId: 'synthetic-list', checked: false, position: 0,
  note: 'Rice', quantity: 2, display: '2 kg Rice',
  unitId: 'kg', unit: { id: 'kg', name: 'kilogram', abbreviation: 'kg' },
  extras: { foreign: 'preserved' }, recipeReferences: [], ...overrides,
});
const response = (updated: ShoppingListItem): ShoppingListItemsCollection => ({
  createdItems: [], updatedItems: [structuredClone(updated)], deletedItems: [],
});

function store(items: ShoppingListItem[]) {
  const writes: ShoppingListItem[] = [];
  let reads = 0;
  const transport: ShoppingCollaborationTransport = {
    readList: async listId => {
      reads++;
      return { listItems: structuredClone(items.filter(value => value.shoppingListId === listId)) };
    },
    update: async payload => {
      writes.push(structuredClone(payload));
      return response(payload);
    },
  };
  return { transport, writes, get reads() { return reads; } };
}

function hasCode(code: ShoppingCollaborationError['code']) {
  return (error: Error) => {
    assert.ok(error instanceof ShoppingCollaborationError);
    assert.equal(error.code, code);
    return true;
  };
}

test('blank quantity is explicitly cleared with zero and stale display text is regenerated', async () => {
  const snapshot = item();
  const shared = store([snapshot]);
  const parsed = parseShoppingQuantity('  ');
  assert.ok(parsed.valid);
  const changes = await updateShoppingQuantity(snapshot, parsed.quantity, shared.transport);
  assert.equal(shared.reads, 1);
  assert.equal(shared.writes.length, 1);
  assert.equal(shared.writes[0].quantity, 0);
  assert.equal(shared.writes[0].display, '');
  assert.equal(shared.writes[0].unitId, 'kg', 'Clearing an amount must not erase the saved unit');
  assert.equal(changes.updatedItems[0].quantity, 0);
});

test('a comma decimal remains exact when adding a quantity to an unspecified article', async () => {
  const snapshot = item({ quantity: 0, display: 'Rice' });
  const shared = store([snapshot]);
  const parsed = parseShoppingQuantity(' 1,5 ');
  assert.ok(parsed.valid);
  await updateShoppingQuantity(snapshot, parsed.quantity, shared.transport);
  assert.equal(shared.writes[0].quantity, 1.5);
  assert.equal(shared.writes[0].display, '');
});

test('quantity edits preserve fresh metadata, recipe references and household choices', async () => {
  const snapshot = item();
  const fresh = buildShoppingCheckedMutation(buildShoppingAssignmentMutation(item({
    position: 9, labelId: 'fresh-label', label: { id: 'fresh-label', name: 'Dry goods' },
    extras: buildShoppingAddedExtras(author, { foreign: { latest: 'retained' } }),
    recipeReferences: [{ id: 'ref', shoppingListItemId: 'rice', recipeId: 'recipe', recipeQuantity: 2, recipeScale: 3 }],
  }), author), collector, true);
  const shared = store([fresh]);
  await updateShoppingQuantity(snapshot, 4, shared.transport);
  assert.deepEqual(shared.writes[0], { ...fresh, quantity: 4, display: '' });
  assert.deepEqual(readShoppingCollaboration(shared.writes[0]), readShoppingCollaboration(fresh));
  assert.equal(snapshot.quantity, 2, 'Opening snapshot stays unchanged');
});

test('an unchanged quantity reads fresh state without writing', async () => {
  for (const quantity of [2, 0]) {
    const snapshot = item({ quantity });
    const shared = store([snapshot]);
    const result = await updateShoppingQuantity(snapshot, quantity || undefined, shared.transport);
    assert.equal(shared.reads, 1);
    assert.equal(shared.writes.length, 0);
    assert.equal(result.updatedItems[0].quantity, quantity);
  }
});

test('invalid numeric quantities cannot reach the update transport', async () => {
  for (const quantity of [-1, NaN, Infinity, -Infinity]) {
    const snapshot = item();
    const shared = store([snapshot]);
    await assert.rejects(updateShoppingQuantity(snapshot, quantity, shared.transport));
    assert.equal(shared.writes.length, 0);
  }
});

test('an intervening quantity change is rejected instead of overwriting another device', async () => {
  const snapshot = item();
  const shared = store([item({ quantity: 3 })]);
  await assert.rejects(updateShoppingQuantity(snapshot, 4, shared.transport), hasCode('conflict'));
  assert.equal(shared.writes.length, 0);
});

test('a changed unit or product rejects a quantity expressed for an older article', async () => {
  const snapshot = item({ foodId: 'rice-food', food: { id: 'rice-food', name: 'Rice' } });
  for (const override of [
    { unitId: 'g', unit: { id: 'g', name: 'gram' } },
    { foodId: 'flour-food', food: { id: 'flour-food', name: 'Flour' } },
  ]) {
    const shared = store([{ ...snapshot, ...override }]);
    await assert.rejects(updateShoppingQuantity(snapshot, 4, shared.transport), hasCode('conflict'));
    assert.equal(shared.writes.length, 0);
  }
});

test('unit names without IDs still protect against an intervening measurement change', async () => {
  const snapshot = item({ unitId: null, unit: { name: 'cup' } });
  const shared = store([{ ...snapshot, unit: { name: 'kilogram' } }]);
  await assert.rejects(updateShoppingQuantity(snapshot, 4, shared.transport), hasCode('conflict'));
  assert.equal(shared.writes.length, 0);
});

test('renaming a manual article while its quantity editor is open does not mutate the replacement', async () => {
  const snapshot = item();
  const shared = store([{ ...snapshot, note: 'Flour' }]);
  await assert.rejects(updateShoppingQuantity(snapshot, 4, shared.transport), hasCode('conflict'));
  assert.equal(shared.writes.length, 0);
});

test('a missing item or an item from another list is not recreated by a quantity edit', async () => {
  const snapshot = item();
  for (const items of [[], [item({ shoppingListId: 'different-list' })]]) {
    const shared = store(items);
    await assert.rejects(updateShoppingQuantity(snapshot, undefined, shared.transport), hasCode('missing'));
    assert.equal(shared.writes.length, 0);
  }
});

test('potential automatic merges are refused before writing a quantity', async () => {
  const snapshot = item();
  const shared = store([snapshot, item({ id: 'duplicate', quantity: 5 })]);
  await assert.rejects(updateShoppingQuantity(snapshot, 4, shared.transport), hasCode('merge-risk'));
  assert.equal(shared.writes.length, 0);
});

test('closing the editor during its fresh read prevents the subsequent PUT', async () => {
  const snapshot = item();
  const shared = store([snapshot]);
  let current = true;
  const transport = {
    ...shared.transport,
    readList: async (listId: string) => {
      const result = await shared.transport.readList(listId);
      current = false;
      return result;
    },
  };
  await assert.rejects(updateShoppingQuantity(snapshot, 4, transport, () => current), hasCode('conflict'));
  assert.equal(shared.writes.length, 0);
});

test('an uncertain quantity write is reported once and never replayed', async () => {
  const snapshot = item();
  const shared = store([snapshot]);
  let attempts = 0;
  const transport = { ...shared.transport, update: async () => {
    attempts++;
    throw new Error('Connection failed after possible commit');
  } };
  await assert.rejects(updateShoppingQuantity(snapshot, 4, transport), hasCode('ambiguous'));
  assert.equal(attempts, 1);
});

test('an unexpected merge, changed amount or lost extras in a reply cannot count as a successful quantity edit', async () => {
  const snapshot = item();
  const shared = store([snapshot]);
  const unexpected: Array<(payload: ShoppingListItem) => ShoppingListItemsCollection> = [
    payload => ({ ...response({ ...payload, id: 'merged-target' }), deletedItems: [snapshot] }),
    payload => response({ ...payload, quantity: 99 }),
    payload => response({ ...payload, extras: {} }),
  ];
  for (const reply of unexpected) {
    let attempts = 0;
    const transport = { ...shared.transport, update: async (payload: ShoppingListItem) => {
      attempts++;
      return reply(payload);
    } };
    await assert.rejects(updateShoppingQuantity(snapshot, 4, transport), hasCode('ambiguous'));
    assert.equal(attempts, 1);
  }
});
