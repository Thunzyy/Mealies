import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecipeReads, sessionRecipeReads } from '../src/lib/recipeReads';
import { clearSessionCache } from '../src/lib/sessionCache';
import { markRecipesChanged } from '../src/lib/recipeChanges';
import type { Recipe } from '../src/types';

const soup: Recipe = { id: '1', slug: 'soup', name: 'Soup', userId: 'u', groupId: 'g', updatedAt: '2026-01-01',
  recipeCategory: [], tags: [], recipeIngredient: [], recipeInstructions: [], notes: [], assets: [] };

test('card nutrition and recipe screen share the pending read, explicit reads stay fresh', async () => {
  let calls = 0;
  const store = createRecipeReads(async () => { calls++; return soup; });
  await store.index(Promise.resolve([soup]), items => items);
  assert.equal(store.preview('soup'), soup);
  const card = store.read('soup');
  assert.equal(store.read('soup'), card);
  await card;
  assert.equal(store.peek('soup')?.recipe, soup);
  assert.equal(calls, 1);
  await store.read('soup');
  assert.equal(calls, 2);
  await store.index(Promise.resolve([{ ...soup, updatedAt: '2026-01-02' }]), items => items);
  assert.equal(store.peek('soup'), undefined);
});

test('old responses never refill a new session or replace an edit', async () => {
  const store = sessionRecipeReads(async () => soup);
  const old = store.read('soup');
  const preview = store.index(Promise.resolve([soup]), items => items);
  clearSessionCache();
  await Promise.all([old, preview]);
  assert.equal(store.preview('soup'), undefined);
  assert.equal(store.peek('soup'), undefined);
  const first = store.read('soup');
  markRecipesChanged();
  const next = store.read('soup');
  assert.notEqual(first, next);
  await Promise.all([first, next]);
  assert.equal(store.peek('soup')?.recipe, soup);
  markRecipesChanged();
  assert.equal(store.peek('soup'), undefined);
});

test('failed reads retry and detail memory is bounded', async () => {
  let fail = true;
  const store = createRecipeReads(async slug => {
    if (fail) throw new Error('offline');
    return { ...soup, slug };
  });
  await assert.rejects(store.read('0'), /offline/);
  fail = false;
  for (let i = 0; i <= 60; i++) await store.read(String(i));
  assert.equal(store.peek('0'), undefined);
  assert.equal(store.peek('60')?.recipe.slug, '60');
});

test('personal votes stay separate from recipe averages and cannot cross sessions', async () => {
  const store = sessionRecipeReads(async () => soup);
  await store.rating('1', Promise.resolve({ rating: 5 }));
  assert.equal(store.peekRating('1'), 5);
  assert.equal(store.peekRating('2'), undefined);
  const old = store.rating('2', Promise.resolve({ rating: 3 }));
  clearSessionCache();
  await old;
  assert.equal(store.peekRating('1'), undefined);
  assert.equal(store.peekRating('2'), undefined);
});
