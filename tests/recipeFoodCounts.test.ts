import test from 'node:test';
import assert from 'node:assert/strict';
import { countRecipeFoods, createRecipeFoodIndex } from '../src/lib/recipeFoodCounts';

const recipe = (...foods: (string | null)[]) => ({ recipeIngredient: foods.map(name => ({ food: name === null ? null : { name } })) });

test('each recipe counts a food once, names are matched case and space insensitively', () => {
  const counts = countRecipeFoods([recipe('Garlic', 'garlic ', 'Onion'), recipe('GARLIC', null), recipe()]);
  assert.deepEqual(counts.get('garlic'), { name: 'Garlic', count: 2 });
  assert.deepEqual(counts.get('onion'), { name: 'Onion', count: 1 });
  assert.equal(counts.size, 2, 'Free-text lines without a Mealie food are not counted');
});

test('the index reads every recipe once per scope, skips a failed read and shares one load', async () => {
  const reads: string[] = [];
  let lists = 0;
  const index = createRecipeFoodIndex(async () => { lists++; return ['a', 'b', 'gone']; }, async slug => {
    reads.push(slug);
    if (slug === 'gone') throw new Error('404');
    return slug === 'a' ? recipe('Garlic') : recipe('Garlic', 'Salt');
  }, 2);
  const [first, second] = await Promise.all([index.load('server\ntoken'), index.load('server\ntoken')]);
  assert.equal(first, second);
  assert.equal(first.get('garlic')?.count, 2);
  assert.equal(first.get('salt')?.count, 1);
  assert.deepEqual(reads.sort(), ['a', 'b', 'gone']);
  await index.load('server\ntoken');
  assert.equal(lists, 1, 'A second load of the same scope makes no request');
  index.clear();
  await index.load('server\ntoken');
  assert.equal(lists, 2, 'Cleared on sign-out');
});

test('a failed recipe list is not cached, so the next opening retries', async () => {
  let attempts = 0;
  const index = createRecipeFoodIndex(async () => { attempts++; if (attempts === 1) throw new Error('offline'); return []; }, async () => recipe());
  await assert.rejects(index.load('s'), /offline/);
  assert.equal((await index.load('s')).size, 0);
  assert.equal(attempts, 2);
});
