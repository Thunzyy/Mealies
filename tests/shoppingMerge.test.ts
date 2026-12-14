import test from 'node:test';
import assert from 'node:assert/strict';
import type { ShoppingListItem, ShoppingListItemsCollection } from '../src/types';
import {
  applyShoppingChanges, countShoppingDuplicates, mergeShoppingDuplicates,
  shoppingMergeBlockKey, shoppingMutationGateFor, ShoppingMergeError, ShoppingMutationGate,
} from '../src/lib/shoppingMerge';

function item(id: string, overrides: Partial<ShoppingListItem> = {}): ShoppingListItem {
  return {
    id, shoppingListId: 'synthetic-list', checked: false, position: 0,
    note: 'riz', isFood: false, quantity: 2, unitId: 'grams',
    extras: { shop: 'local' }, recipeReferences: [], ...overrides,
  };
}

function changes(updated: ShoppingListItem, deleted: ShoppingListItem): ShoppingListItemsCollection {
  return { createdItems: [], updatedItems: [updated], deletedItems: [deleted] };
}

test('different units, foods, labels, notes or metadata never merge', () => {
  const a = item('a');
  for (const mismatch of [
    { unitId: 'cups' }, { foodId: 'another-food' }, { labelId: 'other-label' },
    { extras: { shop: 'another-shop' } }, { note: 'RIZ' }, { quantity: undefined },
    { checked: true }, { food: { id: 'rice', name: 'riz' } },
    { unitId: null, unit: { id: 'grams', name: 'grammes' } },
  ]) {
    assert.equal(countShoppingDuplicates([a, item('b', mismatch)]), 0);
  }
  assert.equal(countShoppingDuplicates([a, item('b'), item('c', { unitId: 'cups' })]), 0,
    'an incompatible possible server target blocks the entire group');
});

test('equal food IDs cannot merge different preparation notes or unresolved references', () => {
  const a = item('a', { foodId: 'rice', note: 'rinsed' });
  assert.equal(countShoppingDuplicates([a, item('b', { foodId: 'rice', note: 'dry' })]), 0);
  const reference = { id: 'ref-a', shoppingListItemId: 'a', recipeId: 'recipe', recipeQuantity: 2, recipeScale: 1 };
  assert.equal(countShoppingDuplicates([
    item('a', { recipeReferences: [reference] }),
    item('b', { recipeReferences: [{ ...reference, id: 'ref-b', shoppingListItemId: 'b', recipeQuantity: 3 }] }),
  ]), 0, 'different ingredient quantities for the same recipe would be lost by the server merger');
});

test('a rejected update causes no client deletion and no subsequent request', async () => {
  let updates = 0;
  let deletes = 0;
  const transport = {
    update: async () => { updates++; throw new Error('response lost'); },
    delete: async () => { deletes++; },
  };
  await assert.rejects(mergeShoppingDuplicates([item('a'), item('b'), item('c')], transport), error => {
    assert.ok(error instanceof ShoppingMergeError);
    assert.equal(error.status, 'ambiguous');
    assert.equal(error.completedCount, 0);
    return true;
  });
  assert.equal(updates, 1);
  assert.equal(deletes, 0);
});

test('the server receives the original quantity and references exactly once', async () => {
  const a = item('a', { recipeReferences: [{ id: 'ref-a', shoppingListItemId: 'a', recipeId: 'recipe-a', recipeQuantity: 2, recipeScale: 1 }] });
  const b = item('b', { quantity: 3, recipeReferences: [{ id: 'ref-b', shoppingListItemId: 'b', recipeId: 'recipe-b', recipeQuantity: 3, recipeScale: 1 }] });
  const result = await mergeShoppingDuplicates([a, b], {
    update: async source => {
      assert.deepEqual(source, a, 'no client-side summing, reference rewriting or metadata stripping');
      return changes({ ...b, quantity: 5, recipeReferences: [...a.recipeReferences!, ...b.recipeReferences!] }, a);
    },
  });
  assert.equal(result.removedCount, 1);
  assert.equal(result.items[0].quantity, 5);
  assert.equal(result.items[0].recipeReferences?.length, 2);
  assert.deepEqual(result.items[0].extras, { shop: 'local' });
});

test('a partial sequence reports acknowledged progress and stops after ambiguity', async () => {
  const a = item('a'); const b = item('b'); const c = item('c'); const d = item('d');
  let calls = 0;
  await assert.rejects(mergeShoppingDuplicates([a, b, c, d], {
    update: async source => {
      calls++;
      if (calls === 1) return changes({ ...b, quantity: 4 }, source);
      throw new Error('timeout after possible server commit');
    },
  }), error => {
    assert.ok(error instanceof ShoppingMergeError);
    assert.equal(error.status, 'partial');
    assert.equal(error.completedCount, 1);
    return true;
  });
  assert.equal(calls, 2);
});

test('successful merges run sequentially and reuse only acknowledged server quantities', async () => {
  const a = item('a'); const b = item('b'); const c = item('c');
  let calls = 0;
  let release = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  const result = mergeShoppingDuplicates([a, b, c], {
    update: async source => {
      calls++;
      if (calls === 1) {
        await pending;
        return changes({ ...b, quantity: 4 }, source);
      }
      assert.equal(source.id, 'b');
      assert.equal(source.quantity, 4);
      return changes({ ...c, quantity: 6 }, source);
    },
  });
  await Promise.resolve();
  assert.equal(calls, 1, 'a second mutation must wait for the first response');
  release();
  assert.equal((await result).removedCount, 2);
  assert.equal(calls, 2);
});

test('lost references or unrelated server mutations stop processing', async () => {
  const a = item('a', { recipeReferences: [{ id: 'ref-a', shoppingListItemId: 'a', recipeId: 'recipe-a', recipeQuantity: 2 }] });
  const b = item('b');
  await assert.rejects(mergeShoppingDuplicates([a, b], {
    update: async () => changes({ ...b, quantity: 4 }, a),
  }), ShoppingMergeError);
  await assert.rejects(mergeShoppingDuplicates([item('a'), b], {
    update: async () => changes(item('unrelated', { quantity: 4 }), item('a')),
  }), ShoppingMergeError);
});

test('shopping write collections apply creations, updates and automatic deletions', () => {
  const result = applyShoppingChanges([item('a'), item('b')], {
    createdItems: [item('c')], updatedItems: [item('b', { quantity: 4 })], deletedItems: [item('a')],
  });
  assert.deepEqual(result.map(value => [value.id, value.quantity]), [['b', 4], ['c', 2]]);
});

test('pending merge markers are separated by server and deployment path', () => {
  assert.equal(shoppingMergeBlockKey('https://one.example/', 'list'), shoppingMergeBlockKey('https://one.example', 'list'));
  assert.notEqual(shoppingMergeBlockKey('https://one.example', 'list'), shoppingMergeBlockKey('https://two.example', 'list'));
  assert.notEqual(shoppingMergeBlockKey('https://one.example/a', 'list'), shoppingMergeBlockKey('https://one.example/b', 'list'));
});

test('a list mutation cannot overlap a merge and a failure releases the local gate', async () => {
  const gate = new ShoppingMutationGate();
  let release = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  const merge = gate.run(async () => { await pending; throw new Error('timeout'); });
  let otherWrites = 0;
  await assert.rejects(gate.run(async () => { otherWrites++; }), /déjà en cours/);
  assert.equal(otherWrites, 0);
  release();
  await assert.rejects(merge, /timeout/);
  await gate.run(async () => { otherWrites++; });
  assert.equal(otherWrites, 1);
});

test('reopening the same list shares its in-flight guard while another server stays independent', async () => {
  const key = shoppingMergeBlockKey('https://reopen.example', 'list');
  const originalScreen = shoppingMutationGateFor(key);
  const reopenedScreen = shoppingMutationGateFor(key);
  let release = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  const operation = originalScreen.run(() => pending);
  await assert.rejects(reopenedScreen.run(async () => {}), /déjà en cours/);
  await shoppingMutationGateFor(shoppingMergeBlockKey('https://elsewhere.example', 'list')).run(async () => {});
  release();
  await operation;
  await reopenedScreen.run(async () => {});
});
