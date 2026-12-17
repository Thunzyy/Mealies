import test from 'node:test';
import assert from 'node:assert/strict';
import { activitiesForWrite, itemName, observeMealieWrites, reportShoppingTripChange, type Activity } from '../src/lib/push/activity';
import { clientEvent, eventFlags, eventKind, previewLabel, pushGroups } from '../src/lib/push/contract';

const listId = '12345678-0000-4000-8000-012345678901';
const shopping = '/api/households/shopping/';
const hint = { screen: 'shopping', listId, list: 'Marché', name: 'Pommes' } as const;

test('retired preferences are dropped without resetting explicit choices', () => {
  assert.deepEqual(eventFlags.parse({ shoppingItemUpdated: true, categoryCreated: true, tagDeleted: false,
    labelUpdated: true, shoppingListUpdated: true, mealCreated: false, recipeUpdated: true }),
  { mealCreated: false, recipeUpdated: true });
  assert.equal(eventFlags.safeParse({ mystery: true }).success, false);
  assert.equal('organization' in pushGroups, false);
  assert.equal(eventKind.safeParse('shoppingListUpdated').success, false);
  assert.deepEqual(activitiesForWrite('/api/organizers/categories', 'POST', {}), []);
  assert.deepEqual(activitiesForWrite(shopping + 'lists/' + listId, 'PUT', {}), []);
});

test('one addition including merges, no extra alert on check, edit or attribution, removal keeps the list', () => {
  const change = { shoppingListId: listId, note: 'Pommes', extras: { other: 'hidden' } };
  const result = { createdItems: [change], updatedItems: [change] };
  const addition = { kind: 'shoppingItemAdded', target: { screen: 'shopping', listId }, preview: { name: 'Pommes', list: 'Marché' } };
  assert.deepEqual(activitiesForWrite(shopping + 'items', 'POST', result, hint), [addition]);
  assert.deepEqual(activitiesForWrite(shopping + 'items', 'POST', { updatedItems: [change] }, hint), [addition]);
  assert.deepEqual(activitiesForWrite(shopping + 'items/1', 'PUT', result), []);
  assert.deepEqual(activitiesForWrite(shopping + 'items/1', 'DELETE', undefined, hint), [{ ...addition, kind: 'shoppingItemDeleted' }]);
  assert.equal(itemName({ food: { name: 'Oignon' }, note: 'rouge' }), 'Oignon');
  assert.equal(activitiesForWrite(shopping + 'lists', 'POST', { name: 'Marché', id: listId })[0].preview?.name, 'Marché');
  assert.equal(activitiesForWrite(shopping + 'lists/' + listId, 'DELETE', null, { screen: 'shopping', name: 'Marché' })[0].preview?.name, 'Marché');
});

test('trip events without assigned shoppers never become household broadcasts', () => {
  const received: Activity[] = [];
  const stop = observeMealieWrites((_, events) => received.push(...events));
  const identity = { serverUrl: 'http://example.test', token: 'test' };
  const row = { id: 'one', shoppingListId: listId, checked: false, note: 'Milk', position: 0 };
  try {
    reportShoppingTripChange(identity, row, { action: 'collected' }, [], 'Market');
    assert.equal(received.length, 0);
    reportShoppingTripChange(identity, row, { action: 'assigned', assignee: 'sam@example.org' }, [listId], 'Market');
    assert.equal(received[0].kind, 'shoppingItemAssigned');
    assert.deepEqual(received[0].preview, { name: 'Milk', list: 'Market', assignee: undefined });
    const event = { kind: received[0].kind, target: received[0].target, id: crypto.randomUUID(), occurredAt: 123 };
    assert.equal(clientEvent.safeParse(event).success, false);
    assert.equal(clientEvent.safeParse({ ...event, tripRecipients: [] }).success, false);
    assert.equal(clientEvent.safeParse({ ...event, tripRecipients: [listId] }).success, false);
    assert.equal(clientEvent.safeParse({ ...event, tripRecipients: ['a'.repeat(64)] }).success, true);
  } finally { stop(); }
});

test('one reassignment uses the assignment preference and the new assignee only', () => {
  const received: Activity[] = [];
  const stop = observeMealieWrites((_, events) => received.push(...events));
  const row = { id: 'one', shoppingListId: listId, checked: false, note: 'Milk', position: 0 };
  const member = crypto.randomUUID();
  try {
    reportShoppingTripChange({ serverUrl: 'https://example.test', token: 'test' }, row,
      { action: 'reassigned', assignee: 'Sam' }, [member], 'Market');
    assert.deepEqual(received, [{
      kind: 'shoppingItemAssigned', target: { screen: 'shopping', listId },
      preview: { name: 'Milk', list: 'Market', assignee: 'Sam', reassigned: true }, tripMemberIds: [member],
    }]);
  } finally { stop(); }
});

test('only the added recipes are shown for a grocery batch', () => {
  const result = { name: 'Weekend', recipeReferences: ['Pie', 'Soup'].map(recipeId => ({ recipeId, recipe: { name: recipeId } })) };
  const [event] = activitiesForWrite(shopping + 'lists/' + listId + '/recipe', 'POST', result,
    { screen: 'shopping', listId, recipeIds: ['Soup'] });
  assert.deepEqual(event.preview, { name: 'Soup', list: 'Weekend' });
  assert.equal(event.recipeId, 'Soup');
});

test('confirmed recipe, meal, cookbook and member activities use names and retain safe destinations', () => {
  const date = '2026-12-20';
  const [meal] = activitiesForWrite('/api/households/mealplans', 'POST', { date, recipe: { name: 'Tarte' } });
  assert.equal(meal.preview?.name, 'Tarte');
  const [removed] = activitiesForWrite('/api/households/mealplans/2', 'DELETE', undefined, { screen: 'planning', date, name: 'Tarte' });
  assert.deepEqual(removed, { ...meal, kind: 'mealDeleted' });
  assert.equal(activitiesForWrite('/api/recipes', 'POST', 'tarte', { screen: 'recipes', name: 'Tarte' })[0].preview?.name, 'Tarte');
  assert.equal(activitiesForWrite('/api/households/cookbooks', 'POST', { name: 'Lunch' })[0].preview?.name, 'Lunch');
  assert.equal(activitiesForWrite('/api/admin/users', 'POST', { username: 'Camille' })[0].preview?.name, 'Camille');
});

test('picture references are local lookup hints and do not enter navigation data', () => {
  const date = '2026-12-20';
  const [meal] = activitiesForWrite('/api/households/mealplans', 'POST', { date, recipe: { id: listId, name: 'Tarte' } });
  assert.equal(meal.recipeId, listId);
  assert.deepEqual(meal.target, { screen: 'planning', date });
  const [removed] = activitiesForWrite('/api/recipes/tarte', 'DELETE', undefined,
    { screen: 'recipes', photo: 'YWJj', name: 'Tarte' });
  assert.equal(removed.photo, 'YWJj');
  assert.deepEqual(removed.target, { screen: 'recipes' });
});

test('previews are bounded, single-line and reject sensitive or arbitrary fields', () => {
  assert.equal(previewLabel('  Pâte\n\u202e à tarte '), 'Pâte à tarte');
  assert.equal(previewLabel('https://example.org/private'), undefined);
  assert.equal(previewLabel('alex@example.org'), undefined);
  assert.equal(previewLabel('A'.repeat(90))?.length, 64);
  const event = { id: listId, kind: 'recipeCreated', target: { screen: 'recipes' }, occurredAt: 12 };
  for (const preview of [{ token: 'secret' }, { actor: 'a\nb' }, { name: 'Z'.repeat(65) }]) {
    assert.equal(clientEvent.safeParse({ ...event, preview }).success, false);
  }
});

test('recipe creation and the initial editor save produce only the creation alert', () => {
  for (const route of ['/api/recipes', '/api/recipes/create/url', '/api/recipes/create/url/stream']) {
    const events = [
      ...activitiesForWrite(route, 'POST', 'tarte'),
      ...activitiesForWrite('/api/recipes/tarte', 'PUT', { name: 'Tarte' }, false),
    ];
    assert.deepEqual(events.map(event => event.kind), ['recipeCreated']);
    assert.equal(activitiesForWrite('/api/recipes/tarte','PUT',{name:'Tarte aux pommes'})[0].kind, 'recipeUpdated');
  }
});
