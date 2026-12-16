import test from 'node:test';
import assert from 'node:assert/strict';
import type { ShoppingLabel, ShoppingListItem } from '../src/types';
import {
  SHOPPING_COLLABORATION_KEY, buildShoppingAssignmentMutation, buildShoppingCheckedMutation,
  type ShoppingActor,
} from '../src/lib/shoppingCollaboration';
import { finishShoppingList, groupShoppingModeItems, type ShoppingModeGroup } from '../src/lib/shoppingMode';

const current: ShoppingActor = { id: 'synthetic-current', name: 'Même nom' };
const other: ShoppingActor = { id: 'synthetic-other', name: 'Même nom' };

function item(id: string, overrides: Partial<ShoppingListItem> = {}): ShoppingListItem {
  return { id, shoppingListId: 'synthetic-list', checked: false, position: 0, note: id, ...overrides };
}

function rowIds(group: ShoppingModeGroup) {
  return group.sections.flatMap(section => section.items.map(row => row.id));
}

test('mode separates personal choices, free items, other accounts and the cart in that order', () => {
  const rows = [
    buildShoppingAssignmentMutation(item('other-choice'), other),
    item('free'),
    buildShoppingCheckedMutation(buildShoppingAssignmentMutation(item('in-cart'), current), other, true),
    buildShoppingAssignmentMutation(item('my-choice'), current),
  ];
  const groups = groupShoppingModeItems(rows, [], current.id);
  assert.deepEqual(groups.map(group => [group.kind, group.count, rowIds(group)]), [
    ['mine', 1, ['my-choice']], ['unclaimed', 1, ['free']], ['other', 1, ['other-choice']], ['cart', 1, ['in-cart']],
  ]);
  assert.equal(groups[2].kind, 'other');
  if (groups[2].kind === 'other') assert.deepEqual(groups[2].actor, other);
});

test('account IDs distinguish identical names and keep renamed snapshots in one personal group', () => {
  const another = { id: 'synthetic-third', name: other.name };
  const rows = [
    buildShoppingAssignmentMutation(item('other-first'), other),
    buildShoppingAssignmentMutation(item('other-renamed'), { ...other, name: 'Nouveau nom' }),
    buildShoppingAssignmentMutation(item('another-same-name'), another),
    buildShoppingAssignmentMutation(item('mine-renamed'), { ...current, name: 'Ancien nom' }),
  ];
  const groups = groupShoppingModeItems(rows, [], current.id);
  assert.deepEqual(groups.map(group => [group.key, rowIds(group)]), [
    ['mine', ['mine-renamed']],
    [`other:${other.id}`, ['other-first', 'other-renamed']],
    [`other:${another.id}`, ['another-same-name']],
  ]);
  assert.equal(new Set(groups.map(group => group.key)).size, 3);
});

test('each responsibility group preserves actual categories and all uncategorized or missing-label items', () => {
  const labels = [
    { id: 'aisle-a', groupId: 'synthetic-group', name: 'Même rayon' },
    { id: 'aisle-b', groupId: 'synthetic-group', name: 'Même rayon' },
  ] satisfies ShoppingLabel[];
  const rows = [
    buildShoppingAssignmentMutation(item('mine-a', { labelId: 'aisle-a' }), current),
    buildShoppingAssignmentMutation(item('mine-b', { labelId: 'aisle-b' }), current),
    item('free-a', { labelId: 'aisle-a' }),
    item('free-missing', { labelId: 'deleted-label' }),
    buildShoppingAssignmentMutation(item('other-embedded', {
      label: { id: 'embedded-aisle', name: 'Rayon intégré' },
    }), other),
    buildShoppingCheckedMutation(item('cart-b', { labelId: 'aisle-b' }), current, true),
    buildShoppingCheckedMutation(item('cart-unlabeled'), other, true),
  ];
  const groups = groupShoppingModeItems(rows, labels, current.id);
  assert.deepEqual(groups.map(group => [group.kind, group.sections.map(section => [section.label?.id ?? null, section.items.map(row => row.id)])]), [
    ['mine', [['aisle-a', ['mine-a']], ['aisle-b', ['mine-b']]]],
    ['unclaimed', [['aisle-a', ['free-a']], [null, ['free-missing']]]],
    ['other', [['embedded-aisle', ['other-embedded']]]],
    ['cart', [['aisle-b', ['cart-b']], [null, ['cart-unlabeled']]]],
  ]);
  assert.deepEqual(groups.flatMap(rowIds).sort(), rows.map(row => row.id).sort());
});

test('the actual checked state takes priority over responsibility or missing collector history', () => {
  const rows = [
    buildShoppingCheckedMutation(item('unknown-owner'), current, true),
    { ...buildShoppingAssignmentMutation(item('other-owner'), other), checked: true },
    item('legacy-checked', { checked: true }),
  ];
  const groups = groupShoppingModeItems(rows, [], current.id);
  assert.deepEqual(groups.map(group => [group.kind, group.count, rowIds(group)]), [
    ['cart', 3, ['unknown-owner', 'other-owner', 'legacy-checked']],
  ]);
});

test('invalid or unsupported choice history is unavailable rather than assumed free; legacy absent history remains free', () => {
  const rows = [
    item('legacy'),
    item('malformed', { extras: { [SHOPPING_COLLABORATION_KEY]: '{broken' } }),
    item('unsupported', { extras: { [SHOPPING_COLLABORATION_KEY]: JSON.stringify({ version: 999 }) } }),
    item('null-history', { extras: { [SHOPPING_COLLABORATION_KEY]: null } }),
    item('checked-invalid', { checked: true, extras: { [SHOPPING_COLLABORATION_KEY]: 'invalid' } }),
  ];
  const groups = groupShoppingModeItems(rows, [], current.id);
  assert.deepEqual(groups.map(group => [group.kind, rowIds(group)]), [
    ['unclaimed', ['legacy']], ['unavailable', ['malformed', 'unsupported', 'null-history']], ['cart', ['checked-invalid']],
  ]);
});

test('grouping an already filtered list preserves the filter and never edits rows, labels or metadata', () => {
  const visible = buildShoppingAssignmentMutation(item('visible', {
    labelId: 'aisle', recipeReferences: [{ id: 'reference', shoppingListItemId: 'visible', recipeId: 'recipe', recipeQuantity: 1 }],
    extras: { foreign: 'preserved' },
  }), current);
  const rows = [visible, item('other-recipe')];
  const labels = [{ id: 'aisle', groupId: 'group', name: 'Rayon' }];
  const before = structuredClone({ rows, labels });
  const filtered = rows.filter(row => row.recipeReferences?.some(reference => reference.recipeId === 'recipe'));
  const groups = groupShoppingModeItems(filtered, labels, current.id);
  assert.deepEqual(groups.flatMap(rowIds), ['visible']);
  assert.equal(groups[0].sections[0].items[0], visible);
  assert.deepEqual({ rows, labels }, before);
  assert.deepEqual(groupShoppingModeItems([], labels, current.id), []);
});

test('checkout rechecks the full list and preserves new, unchecked and foreign rows', async () => {
  const bought = item('one', { checked: true });
  const returned = item('two', { checked: true });
  const otherList = item('three', { checked: true, shoppingListId: 'other' });
  const removed: string[] = [];
  await finishShoppingList('synthetic-list', [bought, returned, otherList, item('four')],
    async () => [bought, bought, item('two'), otherList, item('four', { checked: true }), item('five', { checked: true })],
    async id => { removed.push(id); }, () => true);
  assert.deepEqual(removed, ['one']);
});

test('finishing stops on session changes and on failed deletes', async () => {
  const items = ['one', 'two', 'three'].map(id => item(id, { checked: true }));
  const removed: string[] = [];
  await finishShoppingList('synthetic-list', items, async () => items,
    async id => { removed.push(id); }, () => !removed.length);
  assert.deepEqual(removed, ['one']);
  await assert.rejects(finishShoppingList('synthetic-list', items, async () => items,
    async id => { removed.push(id); throw Error('offline'); }, () => true), /offline/);
  assert.deepEqual(removed, ['one', 'one']);
});
