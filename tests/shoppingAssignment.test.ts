import assert from 'node:assert/strict';
import test from 'node:test';
import type { ShoppingListItem, UserProfile } from '../src/types';
import { assignSelectedShoppingItems, shoppingAssignees, type ShoppingAssignmentTransport } from '../src/lib/shoppingAssignment';
import { buildShoppingAssignmentMutation, readShoppingCollaboration, SHOPPING_COLLABORATION_KEY } from '../src/lib/shoppingCollaboration';

const user: UserProfile = { id: 'self', username: 'self', fullName: 'Self', householdId: 'household', groupId: 'group',
  household: 'Household', group: 'Group', groupSlug: 'group', admin: false };
const other = { id: 'other', username: 'other', fullName: 'Other', householdId: 'household', groupId: 'group' };
const item = (id = 'one'): ShoppingListItem => ({ id, shoppingListId: 'list', position: 0, note: id, quantity: 2, checked: false, extras: { foreign: 'preserved' } });
function fixture(initial = [item()]) {
  const writes: ShoppingListItem[] = [];
  const state = { items: initial, writes, memberReads: 0, reads: 0, members: [other] };
  const transport: ShoppingAssignmentTransport = {
    readMembers: async () => { state.memberReads++; return { items: state.members }; },
    readList: async () => { state.reads++; return { listItems: structuredClone(state.items) }; },
    update: async payload => {
      state.writes.push(payload);
      state.items = state.items.map(row => row.id === payload.id ? payload : row);
      return { createdItems: [], updatedItems: [payload], deletedItems: [] };
    },
  };
  return { state, transport };
}

test('people use household identities, self first, real names, and reject contradictory scope metadata', () => {
  const choices = shoppingAssignees([other, other, { ...other, id: 'same-name' },
    { ...other, id: 'outside', householdId: 'outside' }, { ...other, id: 'outside-group', groupId: 'outside' },
    { ...other, id: 'blank', username: '', fullName: ' ' }, { ...other, id: '', fullName: 'Missing ID' },
    { ...other, id: user.id, fullName: 'Incorrect self' }], user);
  assert.deepEqual(choices, [{ id: 'self', name: 'Self' }, { id: 'other', name: 'Other' }, { id: 'same-name', name: 'Other' }]);
});

test('self assignment works without the members endpoint and preserves quantity and foreign extras', async () => {
  const h = fixture();
  h.transport.readMembers = async () => { throw new Error('Unavailable'); };
  const result = await assignSelectedShoppingItems([item()], user.id, user, h.transport, () => true);
  assert.equal(result.error, null);
  assert.deepEqual(result.completedIds, ['one']);
  assert.deepEqual(readShoppingCollaboration(h.state.items[0]).assignedTo, { id: user.id, name: 'Self' });
  assert.equal(h.state.items[0].quantity, 2);
  assert.equal(h.state.items[0].checked, false);
  assert.equal(h.state.items[0].extras?.foreign, 'preserved');
});

test('another household member is resolved freshly, with a server name rather than a client label', async () => {
  const h = fixture();
  h.state.members = [{ ...other, fullName: 'Updated name' }];
  const result = await assignSelectedShoppingItems([item()], other.id, user, h.transport, () => true);
  assert.equal(result.error, null);
  assert.equal(h.state.memberReads, 1);
  assert.deepEqual(readShoppingCollaboration(h.state.items[0]).assignedTo, { id: other.id, name: 'Updated name' });
});

test('removed or foreign members cannot receive articles and lookup failure never falls back to self', async () => {
  for (const members of [[], [{ ...other, householdId: 'foreign' }], [{ ...other, groupId: 'foreign' }]]) {
    const h = fixture(); h.state.members = members;
    const result = await assignSelectedShoppingItems([item()], other.id, user, h.transport, () => true);
    assert.ok(result.error); assert.equal(h.state.writes.length, 0);
  }
  const h = fixture(); h.transport.readMembers = async () => { throw new Error('Offline'); };
  assert.ok((await assignSelectedShoppingItems([item()], other.id, user, h.transport, () => true)).error);
  assert.equal(h.state.writes.length, 0);
});

test('explicit reassignment and release preserve the cart state and existing authors', async () => {
  const original = buildShoppingAssignmentMutation(item(), { id: 'other', name: 'Other' });
  const h = fixture([original]);
  await assignSelectedShoppingItems([original], user.id, user, h.transport, () => true);
  assert.equal(readShoppingCollaboration(h.state.items[0]).assignedTo?.id, user.id);
  const current = structuredClone(h.state.items[0]);
  await assignSelectedShoppingItems([current], null, user, h.transport, () => true);
  assert.equal(readShoppingCollaboration(h.state.items[0]).assignedTo, null);
  assert.equal(h.state.items[0].checked, false);
  assert.deepEqual(readShoppingCollaboration(h.state.items[0]).addedBy, readShoppingCollaboration(original).addedBy);
});

test('checked or unreadable items are rejected both in the initial snapshot and after refresh', async () => {
  for (const invalid of [{ ...item(), checked: true }, { ...item(), extras: { [SHOPPING_COLLABORATION_KEY]: '{"version":2}' } }]) {
    for (const snapshot of [item(), invalid]) {
      const h = fixture([invalid]);
      const result = await assignSelectedShoppingItems([snapshot], user.id, user, h.transport, () => true);
      assert.ok(result.error); assert.equal(h.state.writes.length, 0);
    }
  }
});

test('cancellation during member loading or the final list read prevents any write', async () => {
  for (const stage of ['members', 'list']) {
    const h = fixture(); let current = true;
    if (stage === 'members') h.transport.readMembers = async () => { current = false; return { items: [other] }; };
    else h.transport.readList = async () => { current = false; return { listItems: [item()] }; };
    const result = await assignSelectedShoppingItems([item()], other.id, user, h.transport, () => current);
    assert.ok(result.error); assert.equal(h.state.writes.length, 0);
  }
});

test('batch keeps acknowledged successes and stops at a concurrent owner without claiming remaining items', async () => {
  const snapshots = [item('one'), item('two'), item('three')];
  const h = fixture([snapshots[0], buildShoppingAssignmentMutation(snapshots[1], { id: 'third', name: 'Third' }), snapshots[2]]);
  const result = await assignSelectedShoppingItems(snapshots, other.id, user, h.transport, () => true);
  assert.deepEqual(result.completedIds, ['one']);
  assert.deepEqual(result.remainingIds, ['two', 'three']);
  assert.ok(result.error); assert.equal(h.state.writes.length, 1);
  assert.equal(readShoppingCollaboration(h.state.items[1]).assignedTo?.id, 'third');
  assert.equal(readShoppingCollaboration(h.state.items[2]).assignedTo, null);
});

test('ambiguous write is never retried and a mixed-list batch never starts', async () => {
  const h = fixture();
  h.transport.update = async payload => { h.state.writes.push(payload); throw new Error('Lost response'); };
  const result = await assignSelectedShoppingItems([item(), item('two')], user.id, user, h.transport, () => true);
  assert.ok(result.error); assert.equal(h.state.writes.length, 1);
  assert.deepEqual(result.completedIds, []); assert.deepEqual(result.remainingIds, ['one', 'two']);
  const fresh = fixture();
  const mixed = await assignSelectedShoppingItems([item(), { ...item('two'), shoppingListId: 'elsewhere' }], other.id, user, fresh.transport, () => true);
  assert.ok(mixed.error); assert.equal(fresh.state.memberReads, 0); assert.equal(fresh.state.writes.length, 0);
});

test('duplicate snapshots are written once and already-correct ownership is a no-op', async () => {
  const h = fixture();
  const result = await assignSelectedShoppingItems([item(), item()], user.id, user, h.transport, () => true);
  assert.deepEqual(result.completedIds, ['one']); assert.equal(h.state.writes.length, 1);
  await assignSelectedShoppingItems(h.state.items, user.id, user, h.transport, () => true);
  assert.equal(h.state.writes.length, 1);
});
