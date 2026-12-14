import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { z } from 'zod';
import * as schemas from '../src/lib/mealieSchemas';
import { createRecipeReads } from '../src/lib/recipeReads';
import type { api as Api } from '../src/lib/mealieApi';

const source = readFileSync('src/lib/mealieApi.ts', 'utf8');
const parsed = ts.createSourceFile('mealieApi.ts', source, ts.ScriptTarget.Latest, true);
const statement = parsed.statements.find(node => ts.isVariableStatement(node)
  && node.declarationList.declarations.some(declaration => declaration.name.getText(parsed) === 'api'));
assert.ok(statement && ts.isVariableStatement(statement));
const declaration = statement.declarationList.declarations.find(node => node.name.getText(parsed) === 'api');
assert.ok(declaration?.initializer && ts.isObjectLiteralExpression(declaration.initializer));
const apiMembers = declaration.initializer.properties;

interface SyntheticPage {page: number; per_page: number; total: number; total_pages: number; items: object[]}
interface SyntheticRating {recipeId: string; rating: number | null; isFavorite: boolean}
interface SyntheticShoppingList {id: string; name: string; groupId: string; householdId: string; listItems: []}
type SyntheticReply = SyntheticPage | SyntheticRating | SyntheticShoppingList | null;
interface ApiContext {api?: typeof Api}

// Execute the API's actual methods with synthetic responses. Query size is
// honored by the fake server, so restoring a silent cap loses real fixture rows.
function harness(names: string[], response: (url: URL) => SyntheticReply) {
  const members = names.map(name => {
    const member = apiMembers.find(node => node.name?.getText(parsed) === name);
    assert.ok(member, `Missing actual API method: ${name}`);
    return member.getText(parsed);
  });
  const requests: Array<{url: URL; options?: RequestInit}> = [];
  const context: ApiContext = {};
  const fetchRating = parsed.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'fetchPersonalRating');
  assert.ok(fetchRating);
  vm.runInNewContext(ts.transpileModule(`${fetchRating.getText(parsed)}\nglobalThis.api = {${members.join(',\n')}};`, {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText, Object.assign(context, {
    z, schemas, URLSearchParams, recipeReads: createRecipeReads(async () => assert.fail('Unexpected recipe request')),
    request: async (schema: z.ZodType, path: string, options?: RequestInit) => {
      const url = new URL(path, 'https://synthetic.example');
      requests.push({url, options});
      return schema.parse(response(url));
    },
    requestVoid: async (path: string, options?: RequestInit) => {
      requests.push({url: new URL(path, 'https://synthetic.example'), options});
    },
  }));
  assert.ok(context.api);
  return {api: context.api, requests};
}

function page(items: object[], url: URL) {
  const size = Number(url.searchParams.get('perPage') ?? 50);
  return {page: 1, per_page: size, total: items.length, total_pages: size === -1 ? 1 : Math.ceil(items.length / size),
    items: size === -1 ? items : items.slice(0, size)};
}

test('non-paginated list screens and selectors retrieve every row beyond their former caps', async () => {
  const cases = [
    {method: 'getShoppingLists', count: 51, path: '/api/households/shopping/lists', extra: {}},
    {method: 'getCookbooks', count: 51, path: '/api/households/cookbooks', extra: {slug: 'book', position: 0, public: false}},
    {method: 'getShoppingLabels', count: 101, path: '/api/groups/labels', extra: {}},
    {method: 'getUnits', count: 201, path: '/api/units', extra: {}},
  ] as const;
  for (const entry of cases) {
    const items = Array.from({length: entry.count}, (_, i) => ({
      id: String(i), name: `Synthetic ${i}`, groupId: 'group', householdId: 'household', ...entry.extra,
    }));
    const h = harness([entry.method], url => page(items, url));
    const result = await h.api[entry.method]();
    assert.equal(result.items.length, items.length, entry.method);
    assert.equal(h.requests.length, 1);
    assert.equal(h.requests[0].url.pathname, entry.path);
  }
});

test('meal plan reads preserve both date limits and include all entries', async () => {
  const items = Array.from({length: 101}, (_, i) => ({
    id: i, groupId: 'group', householdId: 'household', userId: 'user', date: '2026-10-19', entryType: 'dinner',
  }));
  const h = harness(['getMealPlans'], url => page(items, url));
  const result = await h.api.getMealPlans('2026-10-19', '2026-11-01');
  assert.equal(result.items.length, 101);
  assert.equal(h.requests[0].url.searchParams.get('start_date'), '2026-10-19');
  assert.equal(h.requests[0].url.searchParams.get('end_date'), '2026-11-01');
});

test('typed unit search keeps its bounded results and original search text', async () => {
  const items = Array.from({length: 70}, (_, i) => ({id: String(i), name: `Synthetic ${i}`}));
  const h = harness(['getUnits'], url => page(items, url));
  const result = await h.api.getUnits('spoon & cup');
  assert.equal(result.items.length, 50);
  assert.equal(h.requests[0].url.searchParams.get('search'), 'spoon & cup');
  assert.equal(h.requests[0].url.searchParams.get('orderBy'), 'name');
  assert.equal(h.requests[0].url.searchParams.get('orderDirection'), 'asc');
});

test('personal rating reads the current user and writes only a rating, preserving favorites and recipe metadata', async () => {
  const h = harness(['getMyRating', 'setMyRating'], () => ({recipeId: 'recipe', rating: null, isFavorite: true}));
  const rating = await h.api.getMyRating('recipe');
  assert.equal(rating.rating, null);
  assert.equal(rating.isFavorite, true);
  assert.equal(h.requests[0].url.pathname, '/api/users/self/ratings/recipe');
  await h.api.setMyRating('user', 'recipe-slug', 4);
  await h.api.setMyRating('user', 'recipe-slug', null);
  assert.equal(h.requests[1].url.pathname, '/api/users/user/ratings/recipe-slug');
  assert.equal(h.requests[1].options?.method, 'POST');
  assert.deepEqual(JSON.parse(String(h.requests[1].options?.body)), {rating: 4});
  assert.deepEqual(JSON.parse(String(h.requests[2].options?.body)), {rating: 0}, 'Mealie 3.17 ignores null when an existing vote is updated');
});

test('invalid personal ratings are rejected before any mutation', () => {
  const h = harness(['setMyRating'], () => null);
  for (const value of [NaN, Infinity, -1, 6]) assert.throws(() => h.api.setMyRating('user', 'slug', value));
  assert.equal(h.requests.length, 0);
});

test('bulk shopping payload retains one increment per planned occurrence of the same recipe', async () => {
  const h = harness(['addRecipesToShoppingList'], () => ({
    id: 'list', name: 'Synthetic', groupId: 'group', householdId: 'household', listItems: [],
  }));
  await h.api.addRecipesToShoppingList('list', ['rice', 'soup', 'rice']);
  assert.equal(h.requests.length, 1);
  assert.deepEqual(JSON.parse(String(h.requests[0].options?.body)), [
    {recipeId: 'rice', recipeIncrementQuantity: 1},
    {recipeId: 'soup', recipeIncrementQuantity: 1},
    {recipeId: 'rice', recipeIncrementQuantity: 1},
  ]);
});
