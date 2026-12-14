import test from 'node:test';
import assert from 'node:assert/strict';
import {z} from 'zod';
import {bridgeMessageSchema, oidcMessageSchema, parseJson, recipeSchema, savedAccountSchema,
  shoppingCollectionSchema, labelSchema, tokenSchema, pageSchema, recipeSummarySchema, readBridgeMessage, readOidcMessage} from '../src/lib/mealieSchemas';

test('native bridge receivers isolate origin, deployment path and login generation', () => {
  const server = 'https://example.test/mealie';
  const token = JSON.stringify({type: 'token', channel: 'current', token: 'synthetic-token'});
  assert.ok(readBridgeMessage(token, `${server}/login`, server, 'current'));
  for (const url of ['https://identity.example.test/login', 'https://example.test/other/login', 'https://example.test/mealie-other/login']) {
    assert.equal(readBridgeMessage(token, url, server, 'current'), null);
    assert.equal(readOidcMessage(token, url, server), null);
  }
  assert.equal(readBridgeMessage(token, `${server}/login`, server, 'replaced'), null);
  assert.equal(readBridgeMessage(token, `${server}/login`, '', 'current'), null, 'Logout has no accepted server');
  assert.equal(readBridgeMessage('{', `${server}/login`, server, 'current'), null);
  assert.ok(readOidcMessage(token, `${server}/login`, server));
});

test('untrusted login and bridge messages reject malformed JSON and invalid credentials without leaking input', () => {
  for (const value of ['{', 'null', '{"access_token":23}', '{"access_token":""}']) {
    assert.throws(() => parseJson(value, tokenSchema), /JSON invalide|format inattendu/);
  }
  assert.throws(() => parseJson('{"password":"private-synthetic-value"}', tokenSchema), error => {
    assert.ok(error instanceof Error);
    return !error.message.includes('private-synthetic-value');
  });
  assert.throws(() => parseJson('[{"serverUrl":"https://example.test","username":"test","password":false}]', z.array(savedAccountSchema)));
  for (const message of [
    {type: 'token', channel: 'current', token: ''},
    {type: 'progress', channel: 'current', id: 'request', block: {message: 'bad'}},
    {type: 'response', channel: 'current', id: 'request', status: '200', body: '{}', contentType: 'application/json'},
    {type: 'response', channel: 'current', id: 'request', status: 200, body: '{}'},
    {type: 'response', channel: 'current', id: 'request', status: 900, body: '{}', contentType: 'application/json'},
  ]) assert.equal(bridgeMessageSchema.safeParse(message).success, false);
  assert.equal(oidcMessageSchema.safeParse({type: 'token', token: {access_token: 'synthetic'}}).success, false);
});

test('Mealie 3 nullable recipe fields normalize for UI while preserving unedited server metadata', () => {
  const recipe = parseJson(JSON.stringify({
    id: 'recipe', userId: 'user', groupId: 'group', name: 'Recette', slug: 'recette', image: 42,
    description: null, rating: null, tags: null, recipeCategory: null,
    recipeIngredient: [{quantity: 1, unit: null, food: null, note: null, referenceId: 'ingredient', referencedRecipe: null}],
    recipeInstructions: [{text: 'Cuire', ingredientReferences: ['ingredient']}], notes: [], assets: [],
    nutrition: {calories: null, saturatedFatContent: '3'}, orgURL: 'https://example.test/recipe',
    settings: {public: false, showNutrition: true, disableComments: false, locked: false, showAssets: true},
  }), recipeSchema);
  assert.equal(recipe.image, '42');
  assert.equal(recipe.rating, undefined);
  assert.equal(recipe.description, undefined);
  assert.deepEqual(recipe.tags, []);
  assert.equal(recipe.recipeIngredient[0].unit, undefined);
  assert.equal(recipe.orgURL, 'https://example.test/recipe');
  assert.equal(recipe.settings?.showAssets, true);
  assert.deepEqual(recipe.recipeInstructions[0].ingredientReferences, ['ingredient']);
});

test('API list validation rejects malformed nested rows and pagination', () => {
  const row = {id: 'recipe', userId: 'user', groupId: 'group', name: 'Test', slug: 'test'};
  const page = {page: 1, per_page: 50, total: 1, total_pages: 1, items: [row]};
  assert.equal(pageSchema(recipeSummarySchema).safeParse(page).success, true);
  assert.equal(pageSchema(recipeSummarySchema).safeParse({...page, total: '1'}).success, false);
  assert.equal(pageSchema(recipeSummarySchema).safeParse({...page, items: [{...row, tags: [false]}]}).success, false);
});

test('Mealie 3 shopping collections and group labels require no removed legacy fields', () => {
  const item = {id: 'item', shoppingListId: 'list', checked: false, position: 0, quantity: 2,
    foodId: null, unitId: null, food: null, unit: null, extras: null, referencedRecipe: null};
  const collection = shoppingCollectionSchema.parse({createdItems: [], updatedItems: [item], deletedItems: []});
  assert.equal(collection.updatedItems[0].isFood, undefined);
  assert.equal(collection.updatedItems[0].extras, null);
  assert.equal(collection.updatedItems[0].referencedRecipe, null);
  assert.equal(shoppingCollectionSchema.safeParse({...collection, updatedItems: [{...item, checked: 'false'}]}).success, false);
  assert.equal(labelSchema.parse({id: 'label', groupId: 'group', name: 'Épicerie'}).householdId, undefined);
});
