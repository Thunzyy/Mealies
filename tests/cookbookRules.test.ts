import assert from 'node:assert/strict';
import test from 'node:test';
import { blankRule, compileRules, cookbookFields, householdBooks, includeRecipe, isDateField, moveHouseholdBook, operatorsFor, readRules } from '../src/lib/cookbookRules';
import type { Cookbook } from '../src/types';

const id = '11111111-1111-4111-8111-111111111111';
const second = '22222222-2222-4222-8222-222222222222';
function book(id: string, householdId = 'home', position = 0): Cookbook {
  return { id, householdId, position, name: id, groupId: 'group', public: false, slug: id };
}

test('adding a recipe keeps dynamic rules, groups explicit picks and leaves all-recipes books alone', () => {
  const query = 'tags.id IN ["' + second + '"] AND created_at >= "2026-01-01"';
  const first = includeRecipe(query, id);
  assert.equal(first, query + ' OR id IN ["' + id + '"]');
  assert.equal(includeRecipe(first, id), first);
  assert.equal(includeRecipe(first, second), query + ' OR id IN ' + JSON.stringify([id, second]));
  assert.equal(includeRecipe('', id), '');
  assert.throws(() => includeRecipe(query, 'not-an-id'));
});

test('the cookbook builder round trips all Mealie field types and their operators', () => {
  for (const field of cookbookFields) {
    for (const operator of operatorsFor(field)) {
      const dated = isDateField(field);
      const value = dated ? '2028-02-29' : [id, second];
      const query = field + ' ' + operator + ' ' + JSON.stringify(value);
      const draft = readRules({ ...book('a'), queryFilterString: query, queryFilter: {
        parts: [{ attributeName: field, relationalOperator: operator, logicalOperator: null, value }],
      } });
      assert.ok(draft);
      assert.deepEqual(compileRules(draft), { query });
    }
  }
});

test('grouped OR/AND joins preserve parentheses and reject out-of-order grouping', () => {
  const category = { ...blankRule(0), values: [id], left: '(' };
  const date = { ...blankRule(1, 'created_at'), operator: '>=' as const, values: ['2026-11-01'], join: 'OR' as const, right: ')' };
  const another = { ...blankRule(2, 'tags.id'), values: [second] };
  assert.equal(compileRules([category, date, another]).query,
    '(recipe_category.id IN ["' + id + '"] OR created_at >= "2026-11-01") AND tags.id IN ["' + second + '"]');
  assert.equal(compileRules([category]).error, 'groupError');
  assert.equal(compileRules([date, category]).error, 'groupError');
  assert.equal(compileRules([{ ...category, left: '', values: ['a label'] }]).error, 'chooseValues');
  assert.equal(compileRules([{ ...date, right: '', values: ['2026-02-29'] }]).error, 'invalidDate');
  assert.deepEqual(compileRules([]), { query: '' });
});

test('unrecognized or missing parsed filters are protected while an empty cookbook stays editable', () => {
  const raw = { ...book('custom'), queryFilterString: 'name LIKE "test"' };
  assert.equal(readRules(raw), null);
  assert.equal(readRules({ ...raw, queryFilter: { parts: [] } }), null);
  assert.equal(readRules({ ...raw, queryFilter: { parts: [{ attributeName: 'name', relationalOperator: 'LIKE', value: 'test' }] } }), null);
  assert.deepEqual(readRules(book('empty')), []);
});

test('ordering refuses changed membership or order, keeps fresh metadata and excludes other households', () => {
  const first = { ...book('a', 'home', 0), queryFilterString: 'fresh', name: 'Renamed' };
  const next = book('b', 'home', 1);
  const foreign = book('c', 'other', 0);
  const original = [next, foreign, first];
  assert.deepEqual(householdBooks(original, 'home'), [first, next]);
  assert.deepEqual(moveHouseholdBook(original, 'home', ['a','b'], 'b', -1), [{ ...next, position: 0 }, { ...first, position: 1 }]);
  assert.deepEqual(original, [next, foreign, first]);
  assert.equal(moveHouseholdBook(original, 'home', ['b','a'], 'b', -1), null);
  assert.equal(moveHouseholdBook(original, 'home', ['a'], 'b', -1), null);
  assert.equal(moveHouseholdBook(original, 'home', ['a','b'], 'c', -1), null);
  assert.equal(moveHouseholdBook(original, 'home', ['a','b'], 'a', -1), null);
});
