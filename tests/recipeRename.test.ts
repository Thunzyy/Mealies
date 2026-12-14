import test from 'node:test';
import assert from 'node:assert/strict';
import { renamedRecipeDetailParams } from '../src/lib/recipeRename';

const detail = { name: 'RecipeDetail', params: { slug: 'chili-dinde', name: 'Chili dinde' } };

test('points the previous detail screen at the slug Mealie regenerated after a rename', () => {
  assert.deepEqual(
    renamedRecipeDetailParams(detail, 'chili-dinde', { slug: 'chili-dinde-haricots-rouges-3', name: 'Chili dinde haricots rouges (3)' }),
    { slug: 'chili-dinde-haricots-rouges-3', name: 'Chili dinde haricots rouges (3)' },
  );
});

test('keeps the slug but refreshes the title when Mealie keeps the slug', () => {
  assert.deepEqual(renamedRecipeDetailParams(detail, 'chili-dinde', { slug: 'chili-dinde', name: 'Chili' }), { slug: 'chili-dinde', name: 'Chili' });
});

test('leaves other routes and other recipes untouched', () => {
  assert.equal(renamedRecipeDetailParams({ name: 'RecipesList', params: undefined }, 'chili-dinde', { slug: 'new', name: 'New' }), null);
  assert.equal(renamedRecipeDetailParams({ name: 'RecipeDetail', params: { slug: 'other', name: 'Other' } }, 'chili-dinde', { slug: 'new', name: 'New' }), null);
  assert.equal(renamedRecipeDetailParams(undefined, 'chili-dinde', { slug: 'new', name: 'New' }), null);
});

test('never replaces a known slug with an empty one', () => {
  assert.deepEqual(renamedRecipeDetailParams(detail, 'chili-dinde', { slug: '', name: 'Chili' }), { slug: 'chili-dinde', name: 'Chili' });
});
