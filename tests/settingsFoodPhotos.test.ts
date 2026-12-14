import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { z } from 'zod';
import { pageSchema, userSchema } from '../src/lib/mealieSchemas';
import * as models from '../src/lib/settings/dataCatalog';
import * as contract from '../shared/catalogue-contract/contract';
import { catalogueCoverage } from '../src/lib/catalogue/toolPhotoCoverage';
import type * as CatalogApi from '../src/lib/settings/dataCatalogApi';
import type { ShoppingRequestScope } from '../src/lib/mealieApi';
import type { ToolPhotoChange } from '../src/lib/catalogue/localToolPhoto';

const scope: ShoppingRequestScope = { serverUrl: 'https://example.invalid', token: 'fixture', isCurrent: () => true };
const foodPath = '/api/foods';
const destination = { origin: 'https://catalogue.example', language: 'fr' };

function foodFixture() {
  const user = userSchema.parse({ id: 'actor', username: 'organizer', group: 'group', groupId: 'group-id', groupSlug: 'group',
    household: 'home', householdId: 'home-id', householdSlug: 'home', canOrganize: true });
  const rows: models.CatalogItem[] = [{ id: 'kale', name: 'Chou kale' }];
  const writes: string[] = [];
  const photos: { owner: string; change: ToolPhotoChange }[] = [];
  const requests: z.infer<typeof contract.contributionSchema>[] = [];
  const photoUploads: string[] = [];
  const source = ts.transpileModule(readFileSync('src/lib/settings/dataCatalogApi.ts', 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: false },
  }).outputText;
  const dependencies = new Map<string, unknown>(Object.entries({
    zod: { z }, '../mealieSchemas': { pageSchema }, './dataCatalog': models, '../../../shared/catalogue-contract/contract': contract,
    '../../hooks/useRecipeFilterOptions': { clearRecipeFilterOptionsCache() {} },
    '../mealieApi': { api: { getSelf: async () => user }, MealieHttpError: Error },
    '../catalogue/localToolPhoto': {
      foodPhotoOwner: (id: string) => 'food:' + id,
      saveLocalToolPhoto: async (_server: string, _user: string, owner: string, change: ToolPhotoChange) => { photos.push({ owner, change }); },
    },
    '../catalogue/client': {
      async contributeCatalogueItem(_origin: string, payload: z.input<typeof contract.contributionSchema>) { requests.push(contract.contributionSchema.parse(payload)); },
      async contributeToolPhoto(_origin: string, payload: { name: string }) { photoUploads.push(payload.name); },
    },
    './client': {
      settingsRead(schema: z.ZodType, path: string) {
        return schema.parse(rows.find(row => path === foodPath + '/' + row.id));
      },
      settingsWrite(schema: z.ZodType, path: string, method: string, body: { name: string }) {
        assert.equal(path, foodPath); assert.equal(method, 'POST');
        writes.push('POST ' + path);
        const row = { ...body, id: 'created-food' }; rows.push(row);
        return schema.parse(row);
      },
      settingsVoid(path: string, method: string) { writes.push(method + ' ' + path); },
      settingsDelete(path: string) { writes.push('DELETE ' + path); },
    },
  }));
  const exports = {};
  vm.runInNewContext(source, { exports, URLSearchParams, Error, AbortController, setTimeout, clearTimeout,
    require: (name: string) => { assert.ok(dependencies.has(name), 'Unexpected import ' + name); return dependencies.get(name); } });
  // SAFETY: the supplied type describes the exports of the transpiled dataCatalogApi source.
  const api = exports as typeof CatalogApi;
  return { api, user, writes, photos, requests, photoUploads };
}

test('a new food keeps its personal photo under the ID Mealie returns and requests a missing illustration by name only', async () => {
  const fixture = foodFixture();
  const photo = { uri: 'file:///picked/kale.jpg', extension: 'jpg' };
  const draft = { ...models.catalogDraft(undefined, 'home'), name: 'Chou kale frisé' };
  const result = await fixture.api.saveCatalog('foods', undefined, draft, fixture.user, scope, photo, destination);
  assert.deepEqual(fixture.writes, ['POST ' + foodPath]);
  assert.deepEqual(fixture.photos, [{ owner: 'food:created-food', change: photo }]);
  assert.deepEqual(fixture.requests.map(request => [request.kind, request.name, request.language]), [['food', 'Chou kale frisé', 'fr']]);
  assert.deepEqual(fixture.photoUploads, [], 'the CMS photo upload stays reserved for tools');
  assert.equal(result, 'sent');
});

test('an illustrated food sends nothing to the CMS and deleting a food removes its personal photo', async () => {
  const fixture = foodFixture();
  const row = { id: 'kale', name: 'Chou kale' };
  await fixture.api.saveCatalog('foods', row, { ...models.catalogDraft(row, 'home'), description: 'Feuilles' }, fixture.user, scope);
  assert.deepEqual(fixture.writes, ['PUT ' + foodPath + '/kale']);
  assert.deepEqual(fixture.requests, []);
  await fixture.api.bulkCatalogItems('foods', ['kale'], fixture.user, scope, () => {});
  assert.deepEqual(fixture.photos, [{ owner: 'food:kale', change: null }]);
});

test('food coverage reads names like the displayed photo: a quantity prefix does not hide a bundled illustration', () => {
  assert.equal(catalogueCoverage('food', '200 g de carottes', [], 'ready'), 'illustrated');
  assert.equal(catalogueCoverage('food', 'Chou kale frisé', [], 'ready'), 'missing');
  assert.equal(catalogueCoverage('food', 'Chou kale frisé', [], 'loading'), 'loading');
  assert.equal(catalogueCoverage('food', '  ', [], 'ready'), 'unnamed');
});
