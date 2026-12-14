import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureRecipeClassification, selectRecipeClassification } from '../src/lib/recipeClassification';
import type { RecipeTag } from '../src/types';

const item = { id: 'new', name: 'Weekend', slug: 'weekend' };
const translate = (key: string) => key;

test('creating a new classification reads first, trims only its input, and returns the actual server identity', async () => {
  const order: string[] = [];
  const result = await ensureRecipeClassification('  Weekend  ', 'tags', {
    load: async () => { order.push('read'); return { items: [] }; },
    create: async data => { order.push('create'); assert.deepEqual(data, { name: 'Weekend' }); return item; },
  }, translate, () => true);
  assert.deepEqual(order, ['read', 'create']);
  assert.deepEqual(result, { item, choices: [item] });
});

test('existing labels and bilingual category aliases are selected without creating duplicate server records', async () => {
  const lunch = { id: 'original', name: 'Lunch', slug: 'lunch' };
  const result = await ensureRecipeClassification(' Déjeuner ', 'categories', {
    load: async () => ({ items: [lunch] }), create: async () => assert.fail('No duplicate category'),
  }, translate, () => true);
  assert.equal(result?.item, lunch);
  await ensureRecipeClassification(' WEEKEND ', 'tags', {
    load: async () => ({ items: [item] }), create: async () => assert.fail('No duplicate tag'),
  }, translate, () => true);
});

test('an explicit retry after an ambiguous POST performs a fresh read and never replays a successful creation', async () => {
  const stored: RecipeTag[] = []; let writes = 0;
  const source = {
    load: async () => ({ items: [...stored] }),
    create: async () => { writes++; stored.push(item); throw new Error('Synthetic lost response'); },
  };
  await assert.rejects(ensureRecipeClassification('Weekend', 'tags', source, translate, () => true), /lost response/);
  assert.equal(writes, 1);
  const result = await ensureRecipeClassification('Weekend', 'tags', source, translate, () => true);
  assert.equal(result?.item, item); assert.equal(writes, 1);
});

test('failed reads, blank names and cancelled scopes never create a classification', async () => {
  let active = true, reads = 0;
  const source = {
    load: async () => { reads++; active = false; return { items: [] }; },
    create: async () => assert.fail('Cancelled or blank requests cannot write'),
  };
  assert.equal(await ensureRecipeClassification('  ', 'tags', source, translate, () => active), null);
  assert.equal(reads, 0);
  assert.equal(await ensureRecipeClassification('Weekend', 'tags', source, translate, () => active), null);
  assert.equal(reads, 1);
  await assert.rejects(ensureRecipeClassification('Weekend', 'tags', {
    ...source, load: async () => { throw new Error('Synthetic read failure'); },
  }, translate, () => true), /read failure/);
});

test('a successful creation after leaving the scope cannot select anything in the new editor', async () => {
  let active = true;
  assert.equal(await ensureRecipeClassification('Weekend', 'tags', {
    load: async () => ({ items: [] }), create: async () => { active = false; return item; },
  }, translate, () => active), null);
});

test('selection keeps unrelated IDs, reuses selected category aliases and refreshes only the explicitly chosen identity', () => {
  const lunch = { id: 'english', name: 'Lunch', slug: 'lunch' };
  const french = { id: 'french', name: 'Déjeuner', slug: 'dejeuner' };
  const original = [item, lunch];
  assert.equal(selectRecipeClassification(original, french, 'categories', translate), original);
  assert.deepEqual(selectRecipeClassification(original, french, 'tags', translate), [item, lunch, french]);
  assert.deepEqual(selectRecipeClassification(original, { ...item, id: 'refreshed' }, 'tags', translate), [{ ...item, id: 'refreshed' }, lunch]);
  assert.equal(original[0].id, 'new');
});
