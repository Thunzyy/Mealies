import test from 'node:test';
import assert from 'node:assert/strict';
import type { ShoppingListItem } from '../src/types';
import { SHOPPING_COLLABORATION_KEY, buildShoppingAssignmentMutation } from '../src/lib/shoppingCollaboration';
import { emptyShoppingSelection, selectedShoppingItems, shoppingSelectionReducer } from '../src/lib/shoppingSelection';

function item(id: string, overrides: Partial<ShoppingListItem> = {}): ShoppingListItem {
  return { id, shoppingListId: 'synthetic-list', checked: false, position: 0, note: 'Same display name', ...overrides };
}

test('selection is opt-in, cancellation clears every ID and starting again restores no previous selection', () => {
  const free = item('free');
  const initial = emptyShoppingSelection();
  assert.equal(shoppingSelectionReducer(initial, { type: 'toggle', item: free, listId: free.shoppingListId }), initial);
  const started = shoppingSelectionReducer(initial, { type: 'begin' });
  const selected = shoppingSelectionReducer(started, { type: 'toggle', item: free, listId: free.shoppingListId });
  assert.deepEqual([...selected.selectedIds], ['free']);
  assert.equal(free.checked, false, 'Selecting an article must never put it in the cart');
  const cancelled = shoppingSelectionReducer(selected, { type: 'cancel' });
  assert.equal(cancelled.active, false);
  assert.deepEqual([...cancelled.selectedIds], []);
  assert.deepEqual([...selected.selectedIds], ['free'], 'Cancellation does not mutate an earlier state');
  assert.deepEqual(shoppingSelectionReducer(cancelled, { type: 'begin' }), { active: true, selectedIds: new Set() });
});

test('readable unchecked items of the current list can be selected, assigned or not, so they can be reassigned', () => {
  const invalid = [
    item('checked', { checked: true }),
    item('unreadable', { extras: { [SHOPPING_COLLABORATION_KEY]: '{invalid' } }),
    item('other-list', { shoppingListId: 'another-list' }),
  ];
  let selection = shoppingSelectionReducer(emptyShoppingSelection(), { type: 'begin' });
  for (const row of invalid) selection = shoppingSelectionReducer(selection, { type: 'toggle', item: row, listId: 'synthetic-list' });
  assert.deepEqual([...selection.selectedIds], []);
  for (const row of [
    buildShoppingAssignmentMutation(item('own'), { id: 'synthetic-self', name: 'Self' }),
    buildShoppingAssignmentMutation(item('other'), { id: 'synthetic-other', name: 'Other' }),
    item('free'),
  ]) selection = shoppingSelectionReducer(selection, { type: 'toggle', item: row, listId: 'synthetic-list' });
  assert.deepEqual([...selection.selectedIds], ['own', 'other', 'free']);
});

test('selection uses IDs and current rows, preserving names, quantities, categories and unrelated metadata', () => {
  const rows = [
    item('first', { quantity: 2, labelId: 'vegetables', extras: { foreign: 'preserved' } }),
    item('second', { quantity: 4 }),
  ];
  const before = structuredClone(rows);
  let selection = shoppingSelectionReducer(emptyShoppingSelection(), { type: 'begin' });
  selection = shoppingSelectionReducer(selection, { type: 'toggle', item: rows[0], listId: 'synthetic-list' });
  assert.deepEqual(selectedShoppingItems(rows, selection.selectedIds, 'synthetic-list'), [rows[0]]);
  selection = shoppingSelectionReducer(selection, { type: 'toggle', item: rows[1], listId: 'synthetic-list' });
  assert.deepEqual(selectedShoppingItems(rows, selection.selectedIds, 'synthetic-list'), rows);
  selection = shoppingSelectionReducer(selection, { type: 'toggle', item: rows[0], listId: 'synthetic-list' });
  assert.deepEqual([...selection.selectedIds], ['second']);
  assert.deepEqual(rows, before);
});

test('refresh reconciliation removes deleted, checked, unreadable and filtered-out rows but keeps newly claimed ones', () => {
  const rows = ['stays-free', 'deleted', 'checked', 'claimed', 'unreadable', 'filtered-out'].map(id => item(id));
  let selection = shoppingSelectionReducer(emptyShoppingSelection(), { type: 'begin' });
  for (const row of rows) selection = shoppingSelectionReducer(selection, { type: 'toggle', item: row, listId: 'synthetic-list' });
  const refreshed = [
    item('stays-free', { quantity: 7 }),
    item('checked', { checked: true }),
    buildShoppingAssignmentMutation(item('claimed'), { id: 'synthetic-other', name: 'Other' }),
    item('unreadable', { extras: { [SHOPPING_COLLABORATION_KEY]: 'unsupported' } }),
  ];
  const reconciled = shoppingSelectionReducer(selection, { type: 'reconcile', items: refreshed, listId: 'synthetic-list' });
  assert.deepEqual([...reconciled.selectedIds], ['stays-free', 'claimed']);
  assert.equal(reconciled.active, true);
  assert.equal(selectedShoppingItems(refreshed, reconciled.selectedIds, 'synthetic-list')[0].quantity, 7);
  assert.equal(shoppingSelectionReducer(reconciled, { type: 'reconcile', items: refreshed, listId: 'synthetic-list' }), reconciled);
});

test('a partial batch retains only originally selected remaining items that can still be assigned', () => {
  const rows = ['confirmed', 'uncertain', 'not-started'].map(id => item(id));
  let selection = shoppingSelectionReducer(emptyShoppingSelection(), { type: 'begin' });
  for (const row of rows) selection = shoppingSelectionReducer(selection, { type: 'toggle', item: row, listId: 'synthetic-list' });
  const refreshed = [
    buildShoppingAssignmentMutation(rows[0], { id: 'synthetic-self', name: 'Self' }),
    buildShoppingAssignmentMutation(rows[1], { id: 'synthetic-other', name: 'Other' }),
    rows[2], item('not-selected'),
  ];
  const remaining = shoppingSelectionReducer(selection, {
    type: 'remaining', ids: ['uncertain', 'not-started', 'not-selected'], items: refreshed, listId: 'synthetic-list',
  });
  assert.deepEqual([...remaining.selectedIds], ['uncertain', 'not-started']);
  assert.equal(remaining.active, true);
  assert.equal(refreshed[2].checked, false);
});

test('resolving selection rejects another list even with the same ID and de-duplicates current IDs', () => {
  const current = item('same-id');
  const rows = [item('same-id', { shoppingListId: 'another-list' }), current, current];
  assert.deepEqual(selectedShoppingItems(rows, new Set(['same-id', 'missing']), 'synthetic-list'), [current]);
});

test('select all takes every current visible row not in the cart and individual exclusions remain local', () => {
  const free = [item('first'), item('second'), item('third')];
  const rows = [...free, free[0], item('cart', { checked: true }),
    buildShoppingAssignmentMutation(item('mine'), { id: 'self', name: 'Self' }),
    buildShoppingAssignmentMutation(item('theirs'), { id: 'other', name: 'Other' }),
    item('unknown', { extras: { [SHOPPING_COLLABORATION_KEY]: '{"version":2}' } }),
    item('elsewhere', { shoppingListId: 'other-list' }),
  ];
  const before = structuredClone(rows);
  const all = shoppingSelectionReducer(emptyShoppingSelection(), { type: 'selectAll', items: rows, listId: 'synthetic-list' });
  assert.equal(all.active, true);
  assert.deepEqual([...all.selectedIds], ['first', 'second', 'third', 'mine', 'theirs']);
  const exceptOne = shoppingSelectionReducer(all, { type: 'toggle', item: free[1], listId: 'synthetic-list' });
  assert.deepEqual([...exceptOne.selectedIds], ['first', 'third', 'mine', 'theirs']);
  assert.deepEqual(rows, before);
  const refreshed = shoppingSelectionReducer(exceptOne, { type: 'reconcile', items: [...rows, item('new')], listId: 'synthetic-list' });
  assert.deepEqual([...refreshed.selectedIds], ['first', 'third', 'mine', 'theirs'], 'Refresh must not reselect exclusions or newly added rows');
  const repeated = shoppingSelectionReducer(refreshed, { type: 'selectAll', items: [free[1]], listId: 'synthetic-list' });
  assert.deepEqual([...repeated.selectedIds], ['second'], 'Only the visible filtered snapshot is selected by the next explicit action');
  assert.deepEqual([...shoppingSelectionReducer(repeated, { type: 'cancel' }).selectedIds], []);
});

test('select all on an empty or fully unavailable group leaves no selected IDs', () => {
  for (const rows of [[], [item('checked', { checked: true })]]) {
    const result = shoppingSelectionReducer(emptyShoppingSelection(), { type: 'selectAll', items: rows, listId: 'synthetic-list' });
    assert.equal(result.active, true);
    assert.deepEqual([...result.selectedIds], []);
  }
});
