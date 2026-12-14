import test from 'node:test';
import assert from 'node:assert/strict';
import { getRecipeRevision, isRecipeListWrite, markRecipesChanged } from '../src/lib/recipeChanges';

test('recipe writes and ratings mark recipe lists as stale; reads and other writes do not', () => {
  for (const [path, method] of [['/api/recipes', 'POST'], ['/api/recipes/soup', 'PUT'], ['/api/recipes/soup', 'DELETE'],
    ['/api/recipes/soup/image', 'PUT'], ['/api/recipes/create/url/stream', 'POST'], ['/api/users/u1/ratings/soup', 'POST']] as const) {
    assert.equal(isRecipeListWrite(path, method), true, `${method} ${path}`);
  }
  for (const [path, method] of [['/api/recipes?page=1', 'GET'], ['/api/recipes/soup', undefined], ['/api/households/shopping/items', 'POST'],
    ['/api/users/u1/favorites/soup', 'POST'], ['/api/households/mealplans', 'POST'], ['/api/foods/1', 'PUT']] as const) {
    assert.equal(isRecipeListWrite(path, method), false, `${method} ${path}`);
  }
  const before = getRecipeRevision();
  markRecipesChanged();
  assert.equal(getRecipeRevision(), before + 1);
});
