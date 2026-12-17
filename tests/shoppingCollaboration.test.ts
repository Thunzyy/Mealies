import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import type { ShoppingListItem, ShoppingListItemsCollection, UserProfile } from '../src/types';
import {
  SHOPPING_COLLABORATION_KEY, ShoppingAttributionError, ShoppingCollaborationError,
  actorFromUser, assignShoppingItem, claimShoppingItem, canReadShoppingChoice, buildShoppingAddedExtras, buildShoppingAssignmentMutation,
  buildShoppingCheckedMutation, readShoppingCollaboration, recordShoppingAdditions, updateShoppingChecked,
  updateShoppingQuantity, type ShoppingActor, type ShoppingCollaborationTransport,
} from '../src/lib/shoppingCollaboration';

const mother: ShoppingActor = { id: 'synthetic-mother', name: 'Mère' };
const father: ShoppingActor = { id: 'synthetic-father', name: 'Père' };

test('basic cart collection records the collector without inventing an assignment', async () => {
  const shared = store([item()]);
  await updateShoppingChecked(shared.items[0], mother, true, shared.transport, { requireAssignment: false });
  assert.equal(shared.items[0].checked, true);
  assert.equal(readShoppingCollaboration(shared.items[0]).assignedTo, null);
  assert.deepEqual(readShoppingCollaboration(shared.items[0]).checkedBy, mother);
  await updateShoppingChecked(shared.items[0], mother, false, shared.transport, { requireAssignment: false });
  assert.equal(shared.items[0].checked, false);
  assert.equal(readShoppingCollaboration(shared.items[0]).assignedTo, null);
});

test('course-mode cart writes require a readable assignment that has not changed', async () => {
  const assigned = buildShoppingAssignmentMutation(item(), father);
  const unreadable = item('rice', { extras: { [SHOPPING_COLLABORATION_KEY]: 'unknown-format' } });
  for (const [snapshot, fresh] of [
    [item(), item()], [assigned, item()], [assigned, buildShoppingAssignmentMutation(item(), mother)],
    [assigned, unreadable], [unreadable, assigned],
  ]) {
    const shared = store([fresh]);
    await assert.rejects(updateShoppingChecked(snapshot, mother, true, shared.transport, { requireAssignment: true }), ShoppingCollaborationError);
    assert.equal(shared.writes.length, 0);
  }
});

test('an assigned article can be collected for someone else and returned without losing its owner', async () => {
  const shared = store([buildShoppingAssignmentMutation(item(), father)]);
  await updateShoppingChecked(shared.items[0], mother, true, shared.transport, { requireAssignment: true });
  assert.equal(shared.items[0].checked, true);
  assert.deepEqual(readShoppingCollaboration(shared.items[0]).checkedBy, mother);
  assert.deepEqual(readShoppingCollaboration(shared.items[0]).assignedTo, father);
  await updateShoppingChecked(shared.items[0], mother, false, shared.transport, { requireAssignment: true });
  assert.equal(shared.items[0].checked, false);
  assert.deepEqual(readShoppingCollaboration(shared.items[0]).assignedTo, father);
});

test('leaving the screen or mode during a cart reread prevents the write', async () => {
  const shared = store([buildShoppingAssignmentMutation(item(), father)]);
  let current = true;
  await assert.rejects(updateShoppingChecked(shared.items[0], mother, true, {
    ...shared.transport,
    readList: async id => { const result = await shared.transport.readList(id); current = false; return result; },
  }, { requireAssignment: true, isCurrent: () => current }), ShoppingCollaborationError);
  assert.equal(shared.writes.length, 0);
});

function item(id = 'rice', override: Partial<ShoppingListItem> = {}): ShoppingListItem {
  return {
    id, shoppingListId: 'synthetic-list', checked: false, position: 0,
    note: id, quantity: 2, extras: { foreign: 'retained' }, recipeReferences: [], ...override,
  };
}

function response(updated: ShoppingListItem): ShoppingListItemsCollection {
  return { createdItems: [], updatedItems: [structuredClone(updated)], deletedItems: [] };
}

function store(initial: ShoppingListItem[]) {
  let items = structuredClone(initial);
  const writes: ShoppingListItem[] = [];
  let reads = 0;
  const transport: ShoppingCollaborationTransport = {
    readList: async listId => {
      reads++;
      return { listItems: structuredClone(items.filter(value => value.shoppingListId === listId)) };
    },
    update: async payload => {
      writes.push(structuredClone(payload));
      items = items.map(value => value.id === payload.id ? structuredClone(payload) : value);
      return response(payload);
    },
  };
  return { transport, writes, get items() { return items; }, get reads() { return reads; },
    setItems: (next: ShoppingListItem[]) => { items = structuredClone(next); } };
}

test('trip alerts use only post-write assignees on this list, including items in the cart', async () => {
  const sam = { id: crypto.randomUUID(), name: 'Sam' };
  const lee = { id: crypto.randomUUID(), name: 'Lee' };
  const picked = buildShoppingCheckedMutation(buildShoppingAssignmentMutation(item('milk'), sam), mother, true);
  const shared = store([item(), picked]);
  const alerts: unknown[] = [];
  shared.transport.onTripChange = (_, change, recipients) => alerts.push([change, recipients]);
  await assignShoppingItem(shared.items[0], lee, shared.transport);
  await assignShoppingItem(shared.items[0], lee, shared.transport);
  await updateShoppingQuantity(shared.items[0], 3, shared.transport);
  await updateShoppingChecked(shared.items[0], mother, true, shared.transport);
  await updateShoppingChecked(shared.items[0], mother, false, shared.transport);
  await assignShoppingItem(shared.items[0], sam, shared.transport);
  await assignShoppingItem(shared.items[0], null, shared.transport);
  assert.deepEqual(alerts, [
    [{ action: 'assigned', assignee: 'Lee' }, [lee.id, sam.id]],
    [{ action: 'collected' }, [lee.id, sam.id]],
    [{ action: 'returned' }, [lee.id, sam.id]],
    [{ action: 'reassigned', assignee: 'Sam' }, [sam.id]],
    [{ action: 'unassigned', assignee: 'Sam' }, [sam.id]],
  ]);
  shared.transport.update = async payload => response({ ...payload, id: 'merged' });
  await assert.rejects(assignShoppingItem(shared.items[0], lee, shared.transport), ShoppingCollaborationError);
  assert.equal(alerts.length, 5);
});

test('self-selection and release preserve authors and never put an article in the cart', async () => {
  const initial = item('rice', { extras: buildShoppingAddedExtras(mother, { foreign: 'retained' }) });
  const shared = store([initial]);
  await claimShoppingItem(initial, father, true, shared.transport);
  assert.deepEqual(readShoppingCollaboration(shared.items[0]).assignedTo, father);
  assert.deepEqual(readShoppingCollaboration(shared.items[0]).addedBy, [mother]);
  assert.equal(shared.items[0].checked, false);
  assert.equal(readShoppingCollaboration(shared.items[0]).checkedBy, null);
  await claimShoppingItem(shared.items[0], father, false, shared.transport);
  assert.equal(readShoppingCollaboration(shared.items[0]).assignedTo, null);
  assert.equal(shared.items[0].extras?.foreign, 'retained');
  assert.equal(shared.writes.length, 2);
});

test('neither claim nor release can replace another person even from a current snapshot', async () => {
  const initial = buildShoppingAssignmentMutation(item(), mother);
  for (const claimed of [true, false]) {
    const shared = store([initial]);
    await assert.rejects(claimShoppingItem(initial, father, claimed, shared.transport), ShoppingCollaborationError);
    assert.equal(shared.writes.length, 0);
    assert.deepEqual(readShoppingCollaboration(shared.items[0]).assignedTo, mother);
  }
});

test('self-selection rejects an intervening owner and a stale release never clears their choice', async () => {
  for (const initial of [item(), buildShoppingAssignmentMutation(item(), father)]) {
    const shared = store([buildShoppingAssignmentMutation(item(), mother)]);
    for (const claimed of [true, false]) {
      await assert.rejects(claimShoppingItem(initial, father, claimed, shared.transport), error => {
        assert.ok(error instanceof ShoppingCollaborationError);
        assert.equal(error.code, 'conflict');
        return true;
      });
    }
    assert.equal(shared.writes.length, 0);
  }
});

test('a collected item cannot be selected or released and a stale open item cannot overwrite collection', async () => {
  const initial = item();
  const collected = buildShoppingCheckedMutation(initial, mother, true);
  for (const snapshot of [initial, collected]) {
    const shared = store([collected]);
    for (const claimed of [true, false]) {
      await assert.rejects(claimShoppingItem(snapshot, father, claimed, shared.transport), ShoppingCollaborationError);
    }
    assert.equal(shared.writes.length, 0);
    assert.deepEqual(readShoppingCollaboration(shared.items[0]).checkedBy, mother);
  }
});

test('self-selection uses latest quantities, references and unrelated extras from the server', async () => {
  const snapshot = item();
  const fresh = item('rice', { quantity: 7, labelId: 'fruit', position: 6,
    extras: buildShoppingAddedExtras(mother, { foreign: 'latest' }),
    recipeReferences: [{ id: 'ref', shoppingListItemId: 'rice', recipeId: 'recipe', recipeQuantity: 2 }],
  });
  const shared = store([fresh]);
  await claimShoppingItem(snapshot, father, true, shared.transport);
  assert.equal(shared.writes[0].quantity, 7);
  assert.equal(shared.writes[0].labelId, 'fruit');
  assert.equal(shared.writes[0].position, 6);
  assert.deepEqual(shared.writes[0].recipeReferences, fresh.recipeReferences);
  assert.equal(shared.writes[0].extras?.foreign, 'latest');
  assert.deepEqual(readShoppingCollaboration(shared.writes[0]).addedBy, [mother]);
});

test('repeated self-selection or release is read-only, and a rename keeps identity by account ID', async () => {
  for (const [initial, claimed] of [[item(), false], [buildShoppingAssignmentMutation(item(), father), true]] as const) {
    const shared = store([initial]);
    await claimShoppingItem(initial, { ...father, name: 'Renamed' }, claimed, shared.transport);
    assert.equal(shared.reads, 1);
    assert.equal(shared.writes.length, 0);
  }
});

test('collection after a personal choice records the actual collector while keeping the chosen owner', async () => {
  const shared = store([item()]);
  await claimShoppingItem(shared.items[0], father, true, shared.transport);
  await updateShoppingChecked(shared.items[0], mother, true, shared.transport);
  assert.equal(shared.items[0].checked, true);
  assert.deepEqual(readShoppingCollaboration(shared.items[0]).assignedTo, father);
  assert.deepEqual(readShoppingCollaboration(shared.items[0]).checkedBy, mother);
});

test('unrecognized choice metadata is unavailable, including a format changed during the fresh read', async () => {
  for (const raw of ['not-json', JSON.stringify({ version: 2 }), null]) {
    const unknown = item('rice', { extras: { [SHOPPING_COLLABORATION_KEY]: raw } });
    assert.equal(canReadShoppingChoice(unknown), false);
    for (const snapshot of [unknown, item()]) {
      const shared = store([unknown]);
      await assert.rejects(claimShoppingItem(snapshot, father, true, shared.transport), ShoppingCollaborationError);
      assert.equal(shared.writes.length, 0);
      assert.deepEqual(shared.items[0].extras, unknown.extras);
    }
  }
  assert.equal(canReadShoppingChoice(item()), true);
  assert.equal(canReadShoppingChoice(item('rice', { extras: buildShoppingAddedExtras(mother) })), true);
});

test('leaving shopping mode or changing identity while reading prevents the pending choice from writing', async () => {
  const initial = item();
  const shared = store([initial]);
  let active = true;
  const transport: ShoppingCollaborationTransport = {
    ...shared.transport,
    readList: async id => { const result = await shared.transport.readList(id); active = false; return result; },
  };
  await assert.rejects(claimShoppingItem(initial, father, true, transport, () => active), ShoppingCollaborationError);
  assert.equal(shared.writes.length, 0);
  await assert.rejects(claimShoppingItem(initial, father, true, shared.transport, () => false), ShoppingCollaborationError);
  assert.equal(shared.reads, 1);
});

test('actor identity snapshots the account ID and human name without retaining private account fields', () => {
  const user = { id: mother.id, username: 'mother', fullName: ' Mère ', email: 'private@synthetic.invalid',
    group: 'g', groupSlug: 'g', household: 'h', admin: false } satisfies UserProfile;
  assert.deepEqual(actorFromUser(user), mother);
  assert.deepEqual(actorFromUser({ ...user, fullName: ' ' }), { id: mother.id, name: 'mother' });
});

test('new metadata is a SQL-compatible string and preserves every unrelated extra', () => {
  const extras = buildShoppingAddedExtras(mother, { foreign: 'retained', other: '{"v":2}' });
  assert.equal(z.string().safeParse(extras[SHOPPING_COLLABORATION_KEY]).success, true);
  assert.deepEqual(readShoppingCollaboration(item('rice', { extras })), {
    version: 1, addedBy: [mother], unknownHistory: false, assignedTo: null, checkedBy: null, checked: false,
  });
  assert.equal(extras.foreign, 'retained');
  assert.equal(extras.other, '{"v":2}');
});

test('legacy or malformed metadata is unknown instead of inventing attribution', () => {
  const valid = { version: 1, addedBy: [mother], unknownHistory: false, assignedTo: null, checkedBy: null, checked: false };
  for (const raw of [
    undefined, null, {}, valid, 'broken json', JSON.stringify({ ...valid, version: 2 }),
    JSON.stringify({ ...valid, addedBy: ['mother'] }), JSON.stringify({ ...valid, addedBy: [mother, mother] }),
    JSON.stringify({ ...valid, assignedTo: { name: 'anonymous' } }),
    JSON.stringify({ ...valid, checkedBy: father }), JSON.stringify({ ...valid, unknownHistory: 'false' }),
    JSON.stringify({ ...valid, unexpected: 'value' }),
  ]) {
    const state = readShoppingCollaboration(item('rice', { extras: raw === undefined ? {} : { [SHOPPING_COLLABORATION_KEY]: raw } }));
    assert.deepEqual(state.addedBy, []);
    assert.equal(state.unknownHistory, true);
    assert.equal(state.checkedBy, null);
    assert.equal(state.assignedTo, null);
  }
});

test('a visible web checked-state change invalidates the collector but retains contributor and assignment history', () => {
  const assigned = buildShoppingAssignmentMutation(item('rice', { extras: buildShoppingAddedExtras(mother) }), father);
  const collected = buildShoppingCheckedMutation(assigned, father, true);
  assert.deepEqual(readShoppingCollaboration(collected).checkedBy, father);
  const changedByWeb = { ...collected, checked: false };
  const state = readShoppingCollaboration(changedByWeb);
  assert.equal(state.checkedBy, null);
  assert.deepEqual(state.addedBy, [mother]);
  assert.deepEqual(state.assignedTo, father);
  const assignedWhileUnchecked = buildShoppingAssignmentMutation(changedByWeb, mother);
  assert.equal(readShoppingCollaboration({ ...assignedWhileUnchecked, checked: true }).checkedBy, null);
});

test('independent actors share assignment, collection and removal from the cart', async () => {
  const initial = item('rice', { extras: buildShoppingAddedExtras(mother, { foreign: 'retained' }) });
  const shared = store([initial]);
  await assignShoppingItem(initial, father, shared.transport);
  assert.deepEqual(readShoppingCollaboration(shared.items[0]).assignedTo, father);
  await updateShoppingChecked(shared.items[0], father, true, shared.transport);
  assert.deepEqual(readShoppingCollaboration(shared.items[0]).checkedBy, father);
  assert.deepEqual(readShoppingCollaboration(shared.items[0]).addedBy, [mother]);
  await updateShoppingChecked(shared.items[0], mother, false, shared.transport);
  assert.equal(shared.items[0].checked, false);
  assert.equal(readShoppingCollaboration(shared.items[0]).checkedBy, null);
  assert.deepEqual(readShoppingCollaboration(shared.items[0]).assignedTo, father);
  assert.equal(shared.reads, 3);
  assert.equal(shared.writes.length, 3);
});

test('a stale unchecked screen cannot toggle an item another user already collected', async () => {
  const snapshot = item();
  const shared = store([buildShoppingCheckedMutation(snapshot, father, true)]);
  await assert.rejects(updateShoppingChecked(snapshot, mother, true, shared.transport), error => {
    assert.ok(error instanceof ShoppingCollaborationError);
    assert.equal(error.code, 'conflict');
    return true;
  });
  assert.equal(shared.writes.length, 0);
  assert.deepEqual(readShoppingCollaboration(shared.items[0]).checkedBy, father);
});

test('assignment compares the UI expected assignee and refuses another user’s intervening claim', async () => {
  const snapshot = item();
  const shared = store([buildShoppingAssignmentMutation(snapshot, father)]);
  await assert.rejects(assignShoppingItem(snapshot, mother, shared.transport), error => {
    assert.ok(error instanceof ShoppingCollaborationError);
    assert.equal(error.code, 'conflict');
    return true;
  });
  assert.equal(shared.writes.length, 0);
});

test('a fresh full payload preserves quantities, references, categories, position, foreign extras and a concurrent assignment', async () => {
  const snapshot = item();
  const reference = { id: 'ref', shoppingListItemId: 'rice', recipeId: 'recipe', recipeQuantity: 3, recipeScale: 2 };
  const fresh = buildShoppingAssignmentMutation(item('rice', {
    quantity: 17.5, position: 8, foodId: 'food', unitId: 'unit', labelId: 'category',
    recipeReferences: [reference], extras: { foreign: 'latest', nested: '{"other":true}' },
  }), father);
  const shared = store([fresh]);
  await updateShoppingChecked(snapshot, mother, true, shared.transport);
  const payload = shared.writes[0];
  assert.equal(payload.quantity, 17.5);
  assert.equal(payload.position, 8);
  assert.equal(payload.labelId, 'category');
  assert.equal(payload.foodId, 'food');
  assert.equal(payload.unitId, 'unit');
  assert.deepEqual(payload.recipeReferences, [reference]);
  assert.equal(payload.extras?.foreign, 'latest');
  assert.equal(payload.extras?.nested, '{"other":true}');
  assert.deepEqual(readShoppingCollaboration(payload).assignedTo, father);
});

test('Mealie’s deliberate recipe-reference cleanup on collection is acknowledged without restoring deleted references', async () => {
  const snapshot = item('rice', { recipeReferences: [
    { id: 'ref', shoppingListItemId: 'rice', recipeId: 'recipe', recipeQuantity: 2 },
  ] });
  let writes = 0;
  const changes = await updateShoppingChecked(snapshot, father, true, {
    readList: async () => ({ listItems: [snapshot] }),
    update: async payload => { writes++; return response({ ...payload, recipeReferences: [] }); },
  });
  assert.equal(changes.updatedItems[0].recipeReferences?.length, 0);
  assert.equal(writes, 1);
});

test('wire object key ordering is immaterial to acknowledgement of extras and recipe references', async () => {
  const source = item('rice', { recipeReferences: [
    { id: 'ref', shoppingListItemId: 'rice', recipeId: 'recipe', recipeQuantity: 2 },
  ] });
  const result = await assignShoppingItem(source, father, {
    readList: async () => ({ listItems: [source] }),
    update: async payload => response({ ...payload,
      extras: { [SHOPPING_COLLABORATION_KEY]: payload.extras![SHOPPING_COLLABORATION_KEY], foreign: 'retained' },
      recipeReferences: [{ recipeQuantity: 2, recipeId: 'recipe', shoppingListItemId: 'rice', id: 'ref' }],
    }),
  });
  assert.deepEqual(readShoppingCollaboration(result.updatedItems[0]).assignedTo, father);
});

test('a current explicit checked value is a no-op and never rewrites its actor', async () => {
  const current = buildShoppingCheckedMutation(item(), father, true);
  const shared = store([current]);
  await updateShoppingChecked(current, mother, true, shared.transport);
  assert.equal(shared.writes.length, 0);
  assert.deepEqual(readShoppingCollaboration(shared.items[0]).checkedBy, father);
});

test('deleted articles cannot be mutated after the required fresh read', async () => {
  const shared = store([]);
  await assert.rejects(assignShoppingItem(item(), father, shared.transport), error => {
    assert.ok(error instanceof ShoppingCollaborationError);
    assert.equal(error.code, 'missing');
    return true;
  });
  assert.equal(shared.writes.length, 0);
});

test('unchecked metadata writes stop before Mealie can auto-merge another possible target', async () => {
  const source = item();
  const shared = store([source, item('duplicate', { note: source.note, unitId: 'different-unit' })]);
  await assert.rejects(assignShoppingItem(source, father, shared.transport), error => {
    assert.ok(error instanceof ShoppingCollaborationError);
    assert.equal(error.code, 'merge-risk');
    return true;
  });
  assert.equal(shared.writes.length, 0);
});

test('an unconfirmed automatic merge never causes a follow-up write to an inferred target', async () => {
  const source = item();
  let writes = 0;
  await assert.rejects(updateShoppingChecked(source, mother, true, {
    readList: async () => ({ listItems: [source] }),
    update: async payload => {
      writes++;
      return { createdItems: [], updatedItems: [{ ...payload, id: 'other-target' }], deletedItems: [source] };
    },
  }), error => {
    assert.ok(error instanceof ShoppingCollaborationError);
    assert.equal(error.code, 'ambiguous');
    return true;
  });
  assert.equal(writes, 1);
});

test('lost actor metadata or quantities in an otherwise successful response are not reported as saved', async () => {
  for (const change of [
    (payload: ShoppingListItem) => ({ ...payload, extras: {} }),
    (payload: ShoppingListItem) => ({ ...payload, quantity: 99 }),
  ]) {
    let writes = 0;
    const source = item();
    await assert.rejects(updateShoppingChecked(source, mother, true, {
      readList: async () => ({ listItems: [source] }),
      update: async payload => { writes++; return response(change(payload)); },
    }), ShoppingCollaborationError);
    assert.equal(writes, 1);
  }
});

test('a timeout after a possibly committed action is never automatically retried', async () => {
  const source = item();
  let writes = 0;
  await assert.rejects(updateShoppingChecked(source, mother, true, {
    readList: async () => ({ listItems: [source] }),
    update: async () => { writes++; throw new Error('response lost'); },
  }), error => {
    assert.ok(error instanceof ShoppingCollaborationError);
    assert.equal(error.code, 'ambiguous');
    return true;
  });
  assert.equal(writes, 1);
});

test('manual new articles receive a known contributor after the acknowledged creation', async () => {
  const added = item();
  const shared = store([added]);
  const result = await recordShoppingAdditions([], [added], mother, shared.transport, { createdItemIds: [added.id] });
  assert.equal(result.attributedCount, 1);
  assert.equal(shared.items[0].quantity, 2);
  assert.deepEqual(readShoppingCollaboration(shared.items[0]).addedBy, [mother]);
  assert.equal(readShoppingCollaboration(shared.items[0]).unknownHistory, false);
});

test('a concurrently created item merged by POST remains unknown history despite being absent from the pre-read', async () => {
  const mergedConcurrentTarget = item('new-between-read-and-post', { quantity: 6 });
  const shared = store([mergedConcurrentTarget]);
  await recordShoppingAdditions([], [mergedConcurrentTarget], mother, shared.transport, { createdItemIds: [] });
  const state = readShoppingCollaboration(shared.items[0]);
  assert.deepEqual(state.addedBy, [mother]);
  assert.equal(state.unknownHistory, true);
});

test('merged manual additions retain prior authors, assignment and fresh quantities without inventing the historical creator', async () => {
  const original = buildShoppingAssignmentMutation(item(), father);
  const afterMerge = { ...original, quantity: 5 };
  const shared = store([{ ...afterMerge, quantity: 7 }]);
  await recordShoppingAdditions([original], [afterMerge], mother, shared.transport);
  assert.equal(shared.writes[0].quantity, 7, 'a later contributor’s quantities must not be overwritten');
  const state = readShoppingCollaboration(shared.items[0]);
  assert.deepEqual(state.addedBy, [mother]);
  assert.equal(state.unknownHistory, true, 'the old row’s author is still unknown');
  assert.deepEqual(state.assignedTo, father);
});

test('repeated contributors deduplicate by account ID and merged app history stays complete', async () => {
  const original = item('rice', { extras: buildShoppingAddedExtras(mother) });
  const shared = store([{ ...original, quantity: 4 }]);
  await recordShoppingAdditions([original], shared.items, father, shared.transport);
  const once = structuredClone(shared.items);
  shared.setItems([{ ...shared.items[0], quantity: 6 }]);
  await recordShoppingAdditions(once, shared.items, mother, shared.transport);
  assert.deepEqual(readShoppingCollaboration(shared.items[0]).addedBy, [mother, father]);
  assert.equal(readShoppingCollaboration(shared.items[0]).unknownHistory, false);
});

test('recipe additions attribute only requested reference increases, preserving unrelated concurrent additions', async () => {
  const ref = { id: 'ref', shoppingListItemId: 'rice', recipeId: 'requested', recipeQuantity: 2, recipeScale: 1 };
  const original = item('rice', { recipeReferences: [ref], extras: buildShoppingAddedExtras(mother) });
  const merged = { ...original, quantity: 4, recipeReferences: [{ ...ref, recipeScale: 2 }] };
  const unrelated = item('bread', { recipeReferences: [
    { ...ref, id: 'other-ref', shoppingListItemId: 'bread', recipeId: 'other-recipe' },
  ] });
  const shared = store([merged, unrelated, item('milk')]);
  await recordShoppingAdditions([original], shared.items, father, shared.transport, { recipeIds: ['requested'] });
  assert.deepEqual(shared.writes.map(value => value.id), ['rice']);
  assert.deepEqual(readShoppingCollaboration(shared.items[0]).addedBy, [mother, father]);
  assert.deepEqual(shared.items[0].recipeReferences, merged.recipeReferences);
  assert.equal(readShoppingCollaboration(shared.items[1]).unknownHistory, true);
});

test('recipe reference scale increases count even if a conversion leaves quantity unchanged', async () => {
  const ref = { id: 'ref', shoppingListItemId: 'rice', recipeId: 'requested', recipeQuantity: 2, recipeScale: 1 };
  const original = item('rice', { recipeReferences: [ref] });
  const merged = { ...original, recipeReferences: [{ ...ref, recipeScale: 2 }] };
  const shared = store([merged]);
  assert.equal((await recordShoppingAdditions([original], [merged], father, shared.transport,
    { recipeIds: ['requested'] })).attributedCount, 1);
});

test('metadata and ordering changes without an addition never claim an author', async () => {
  const original = item();
  const changed = { ...original, position: 5 };
  const shared = store([changed]);
  assert.equal((await recordShoppingAdditions([original], [changed], father, shared.transport)).attributedCount, 0);
  assert.equal(shared.writes.length, 0);
});

test('partial attribution preserves acknowledged progress and says that creation already succeeded', async () => {
  const first = item('rice'); const second = item('milk'); const third = item('bread');
  const shared = store([first, second, third]);
  let writes = 0;
  const update = shared.transport.update;
  shared.transport.update = async payload => {
    writes++;
    if (writes === 2) throw new Error('response lost');
    return update(payload);
  };
  await assert.rejects(recordShoppingAdditions([], [first, second, third], mother, shared.transport), error => {
    assert.ok(error instanceof ShoppingAttributionError);
    assert.equal(error.creationApplied, true);
    assert.equal(error.completedCount, 1);
    assert.match(error.message, /Ne les ajoutez pas/);
    return true;
  });
  assert.equal(writes, 2);
  assert.deepEqual(readShoppingCollaboration(shared.items[0]).addedBy, [mother]);
  assert.equal(readShoppingCollaboration(shared.items[2]).addedBy.length, 0);
});

test('a disappearing merged candidate fails attribution without claiming a guessed replacement', async () => {
  const candidate = item('rice'); const replacement = item('other');
  const shared = store([replacement]);
  await assert.rejects(recordShoppingAdditions([], [candidate], mother, shared.transport), ShoppingAttributionError);
  assert.equal(shared.writes.length, 0);
});
