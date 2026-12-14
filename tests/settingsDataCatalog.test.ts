import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { z, type JSONType } from 'zod';
import * as models from '../src/lib/settings/dataCatalog';
import { pageSchema, userSchema } from '../src/lib/mealieSchemas';
import type * as Catalog from '../src/lib/settings/dataCatalogApi';
import type { ShoppingRequestScope } from '../src/lib/mealieApi';

const actor = userSchema.parse({
  id: 'member', username: 'member', group: 'Test', groupId: 'group', groupSlug: 'test', household: 'Test home',
  householdId: 'household-uuid', householdSlug: 'test-home', canOrganize: true,
});
const scope: ShoppingRequestScope = { serverUrl: 'https://synthetic.example', token: 'fixture', isCurrent: () => true };
const source = ts.transpileModule(readFileSync('src/lib/settings/dataCatalogApi.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function service(responses: object[] = [], fresh = actor, failPath = '') {
  const entries: { path: string; method: string; body?: JSONType }[] = [];
  const record = (path: string, method: string, body?: JSONType) => {
    entries.push({ path, method, body });
    if (path === failPath) throw new Error('synthetic failure');
  };
  const dependencies = new Map(Object.entries({
    zod: { z }, 'expo-file-system/legacy': {}, '../saveFile': {}, '../mealieSchemas': { pageSchema }, '../catalogue/client': {},
    '../catalogue/localToolPhoto': { saveLocalToolPhoto: async () => {} },
    '../../hooks/useRecipeFilterOptions': { clearRecipeFilterOptionsCache: () => {} },
    '../mealieApi': { api: { getSelf: async () => fresh } }, './dataCatalog': models,
    './client': {
      settingsRead: async (schema: z.ZodType, path: string) => { record(path, 'GET'); return schema.parse(responses.shift()); },
      settingsVoid: async (path: string, method: string, body: JSONType) => record(path, method, body),
      settingsDelete: async (path: string) => record(path, 'DELETE'),
    },
  }));
  // SAFETY: the actual compiled module writes its named exports to this object before the harness returns it.
  const api = {} as typeof Catalog;
  vm.runInNewContext(source, { exports: api, URLSearchParams, require: (name: string) => dependencies.get(name) });
  return { api, entries };
}

test('opening recipes for ingredients or utensils sends one query parameter per selected server identity', async () => {
  for (const kind of ['foods', 'tools'] as const) {
    const recipe = { id: 'r1', name: 'Soupe', slug: 'soupe' };
    const { api, entries } = service([{ items: [recipe], page: 1, per_page: 1, total: 1, total_pages: 1 }]);
    const result = await api.catalogRecipes(kind, ['id-A', 'id-B'], scope);
    assert.equal(result[0].id, recipe.id);
    assert.equal(entries.length, 1);
    const url = new URL(entries[0].path, scope.serverUrl);
    assert.equal(url.pathname, '/api/recipes');
    assert.deepEqual(url.searchParams.getAll(kind), ['id-A', 'id-B']);
  }
});

test('food on-hand is scoped to the current household slug and preserves other households added while editing', async () => {
  const opened = { id: 'food', name: 'Riz', householdsWithIngredientFood: ['test-home','other-home'] };
  const fresh = { ...opened, householdsWithIngredientFood: [...opened.householdsWithIngredientFood, 'third-home'],
    description: 'changed elsewhere', extras: { provenance: 'verified' }, label: { name: 'A', color: '#abc', id: 'label' } };
  const draft = models.catalogDraft(opened, actor.householdSlug);
  assert.equal(draft.onHand, true);
  const { api, entries } = service([fresh]);
  await api.saveCatalog('foods', opened, { ...draft, onHand: false }, actor, scope);
  assert.deepEqual(JSON.parse(JSON.stringify(entries)), [
    { path: '/api/foods/food', method: 'GET' },
    { path: '/api/foods/food', method: 'PUT', body: { ...fresh, householdsWithIngredientFood: ['other-home','third-home'] } },
  ]);
});

test('unit editor keeps its decimal quantity, validates the conversion pair and removes only reserved or repeated aliases', () => {
  const draft = { ...models.catalogDraft(), name: 'cuillère', pluralName: 'cuillères', abbreviation: 'c.',
    standardQuantity: '14,75', standardUnit: 'milliliter', aliases: 'c.\n spoon \nspoon\ncuillère\ncuillères\nSpoon' };
  const edit = models.catalogEdits('units', draft, undefined, undefined);
  assert.equal(edit.standardQuantity, 14.75);
  assert.deepEqual(edit.aliases, [{ name: 'spoon' }, { name: 'Spoon' }]);
  for (const quantity of ['0', '-1', '', 'a']) assert.equal(models.validCatalogDraft('units', { ...draft, standardQuantity: quantity }), false);
  assert.equal(models.validCatalogDraft('units', { ...draft, standardUnit: '' }), false);
  assert.equal(models.validCatalogDraft('units', { ...draft, standardQuantity: '', standardUnit: '' }), true);
});

test('native organizer CRUD checks live permissions and scope before sending changes', async () => {
  for (const stale of [{ ...actor, canOrganize: false }, { ...actor, groupId: 'new-group' }, { ...actor, id: 'another' },
    { ...actor, householdId: 'other-household' }]) {
    const { api, entries } = service([], stale);
    await assert.rejects(api.saveCatalog('tags', undefined, { ...models.catalogDraft(), name: 'Tag' }, actor, scope));
    await assert.rejects(api.seedCatalog('foods', 'fr-FR', actor, scope));
    assert.deepEqual(entries, []);
  }
});

test('merge, seed and recipe-action creation use the Mealie routes and wire fields', async () => {
  const { api, entries } = service();
  await api.mergeCatalog('units', 'source', 'target', actor, scope);
  await api.mergeCatalog('foods', 'source', 'target', actor, scope);
  await api.seedCatalog('labels', 'fr-FR', actor, scope);
  await api.saveCatalog('actions', undefined, { ...models.catalogDraft(), name: 'Test', url: 'https://synthetic.example/notify', actionType: 'post' }, actor, scope);
  await assert.rejects(api.mergeCatalog('foods', 'same', 'same', actor, scope));
  assert.deepEqual(JSON.parse(JSON.stringify(entries)), [
    { path: '/api/units/merge', method: 'PUT', body: { fromUnit: 'source', toUnit: 'target' } },
    { path: '/api/foods/merge', method: 'PUT', body: { fromFood: 'source', toFood: 'target' } },
    { path: '/api/groups/seeders/labels', method: 'POST', body: { locale: 'fr-FR' } },
    { path: '/api/households/recipe-actions', method: 'POST', body: { title: 'Test', url: 'https://synthetic.example/notify', actionType: 'post' } },
  ]);
});

test('bulk mutations confirm items individually and stop at the first failure', async () => {
  const { api, entries } = service([], actor, '/api/organizers/tags/b');
  const confirmed: string[] = [];
  await assert.rejects(api.bulkCatalogItems('tags', ['a','b','c'], actor, scope, id => confirmed.push(id)));
  assert.deepEqual(confirmed, ['a']);
  assert.deepEqual(entries.map(r => r.path), ['/api/organizers/tags/a','/api/organizers/tags/b']);
  const labels = service([{ id: 'a', name: 'Riz', labelId: null, extras: { key: 'value' } }]);
  await labels.api.bulkCatalogItems('foods', ['a'], actor, scope, () => {}, 'label');
  assert.deepEqual(JSON.parse(JSON.stringify(labels.entries[1].body)), { id: 'a', name: 'Riz', labelId: 'label', extras: { key: 'value' } });
});

test('all organizer drilldowns use a read-only recipe filter and catalogs reject truncated results', async () => {
  const page = { page: 1, per_page: -1, total: 1, total_pages: 1, items: [{ id: 'r', name: 'Risotto', slug: 'risotto' }] };
  for (const kind of ['categories', 'tags', 'tools'] as const) {
    const { api, entries } = service([page]);
    assert.equal((await api.catalogRecipes(kind, ['real-id'], scope))[0].slug, 'risotto');
    const url = new URL(entries[0].path, scope.serverUrl);
    assert.equal(url.pathname, '/api/recipes');
    assert.equal(url.searchParams.get(kind), 'real-id');
    assert.equal(url.searchParams.get('perPage'), '-1');
    assert.equal(entries.length, 1);
  }
  const { api } = service([{ ...page, total: 2 }]);
  await assert.rejects(api.listCatalog('categories', scope), /Incomplete/);
});
