import test from 'node:test';
import assert from 'node:assert/strict';
import { groupShoppingItems, parseShoppingQuantity } from '../src/lib/shoppingPresentation';
import type { ShoppingListItem } from '../src/types';

test('shopping quantities preserve decimal commas and reject partial, nonpositive or nonfinite values', () => {
  assert.deepEqual(parseShoppingQuantity(' 1,5 '), { valid: true, quantity: 1.5 });
  assert.deepEqual(parseShoppingQuantity('1.5'), { valid: true, quantity: 1.5 });
  assert.deepEqual(parseShoppingQuantity(',25'), { valid: true, quantity: 0.25 });
  assert.deepEqual(parseShoppingQuantity(''), { valid: true });
  for (const input of ['0', '-1', '2 kg', '1,2,3', 'Infinity', '1e309', '2.5.3']) {
    assert.deepEqual(parseShoppingQuantity(input), { valid: false }, input);
  }
});

const item = (id: string, extra: Partial<ShoppingListItem> = {}): ShoppingListItem => ({
  id, shoppingListId: 'list', checked: false, position: 0, ...extra,
});

test('unknown, missing and embedded shopping labels never hide items or duplicate them', () => {
  const items = [
    item('known', { labelId: 'known-label' }),
    item('unknown', { labelId: 'deleted-or-truncated' }),
    item('embedded', { labelId: 'embedded-label', label: { id: 'embedded-label', name: 'Other aisle' } }),
    item('unassigned'),
  ];
  const groups = groupShoppingItems(items, [{ id: 'known-label', groupId: 'group', name: 'Known aisle' }]);
  assert.deepEqual(groups.flatMap(group => group.items.map(row => row.id)).sort(), items.map(row => row.id).sort());
  assert.equal(groups[0].label?.name, 'Known aisle');
  assert.equal(groups[1].label?.name, 'Other aisle');
  assert.deepEqual(groups[2].items.map(row => row.id), ['unknown', 'unassigned']);
  assert.equal(groupShoppingItems(items, []).flatMap(group => group.items).length, items.length);
  assert.deepEqual(groupShoppingItems([], []), []);
});
