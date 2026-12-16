import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { routesAfterCreate } from '../src/lib/newRecipeRoutes';
import { recipeContentDraft, serializeRecipeContent, withStarterRows } from '../src/lib/recipeEditDraft';

test('a new recipe opens its page with the editor on top, exactly as editing an existing one', () => {
  const routes = [{ key: 'list', name: 'RecipesList' }, { key: 'add', name: 'AddRecipe' }];
  assert.deepEqual(routesAfterCreate(routes, 'add', { slug: 'soupe', name: 'Soupe', autoParse: true }), [
    { key: 'list', name: 'RecipesList' },
    { name: 'RecipeDetail', params: { slug: 'soupe', name: 'Soupe' } },
    { name: 'RecipeEdit', params: { slug: 'soupe', name: 'Soupe', autoParse: true, initialSave: true } },
  ]);
});

test('an empty recipe starts with one ingredient and one step to fill, which are never saved empty', () => {
  let n = 0;
  const draft = withStarterRows(recipeContentDraft({ recipeIngredient: [], recipeInstructions: [], notes: [] }), () => `k${++n}`);
  assert.equal(draft.ingredients.length, 1);
  assert.equal(draft.steps.length, 1);
  const saved = serializeRecipeContent(draft.ingredients, draft.steps, draft.notes);
  assert.deepEqual(saved.recipeIngredient, []);
  assert.deepEqual(saved.recipeInstructions, []);
  const full = recipeContentDraft({ recipeIngredient: [{ note: 'sel' }], recipeInstructions: [{ text: 'Cuire' }], notes: [] });
  assert.equal(withStarterRows(full, () => 'x'), full, 'A recipe with content is left as it is');
});

test('Add recipe and the editor use them', () => {
  const add = readFileSync('src/screens/AddRecipeScreen.tsx', 'utf8');
  assert.doesNotMatch(add, /navigation\.replace\('RecipeEdit'/);
  assert.match(add, /routesAfterCreate\(/);
  const edit = readFileSync('src/screens/RecipeEditScreen.tsx', 'utf8');
  assert.match(edit, /withStarterRows\(recipeContentDraft\(r\), uid\)/);
});
