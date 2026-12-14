import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { headerCalories } from '../src/lib/recipeNutrition';
import { itemRecipeNames } from '../src/lib/shoppingRecipeSource';
import type { ShoppingListItem, ShoppingListRecipeRef } from '../src/types';

test('the recipe header shows Mealie\'s own calories per serving only when they are a plain number', () => {
  assert.equal(headerCalories({ calories: '320' }), '320');
  assert.equal(headerCalories({ calories: ' 412,5 ' }), '412,5');
  assert.equal(headerCalories({ calories: 'about 300 kcal' }), null, 'Free text stays in the nutrition card');
  assert.equal(headerCalories({ calories: '' }), null);
  assert.equal(headerCalories(undefined), null);
});

// Only the fields itemRecipeNames reads; the summary's other fields play no part.
const listRef = (recipeId: string, name: string): Pick<ShoppingListRecipeRef, 'recipeId'> & { recipe: { name: string } } => ({ recipeId, recipe: { name } });
const item = (recipeIds: string[]): ShoppingListItem => ({
  id: 'i', shoppingListId: 'l', checked: false, position: 0,
  recipeReferences: recipeIds.map((recipeId, index) => ({ id: `r${index}`, shoppingListItemId: 'i', recipeId, recipeQuantity: 1 })),
});

test('a shopping item names the recipes it came from, once each, never an unknown one', () => {
  const refs = [listRef('a', 'Gratin'), listRef('b', 'Soupe')];
  assert.deepEqual(itemRecipeNames(item(['a', 'b', 'a']), refs), ['Gratin', 'Soupe']);
  assert.deepEqual(itemRecipeNames(item(['gone']), refs), [], 'A recipe no longer on the list is not guessed');
  assert.deepEqual(itemRecipeNames(item([]), refs), []);
  assert.deepEqual(itemRecipeNames({ ...item([]), recipeReferences: undefined }, undefined), []);
});

test('the header and the shopping rows use them', () => {
  const header = readFileSync('src/components/RecipeHeaderSummary.tsx', 'utf8');
  // Time and calories are an icon and a number above Serves | Last made.
  assert.match(header, /facts\.push\(\{ icon: 'flame', value: kcal, spoken: t\('recipeHeader\.caloriesSpoken'/);
  assert.match(header, /facts\.push\(\{ icon: 'clock', value: compactDuration\(duration\)/);
  assert.match(header, /<AppIcon name="pot"[^]*?t\('recipeHeader\.lastMade'\)[^]*?>\{madeLabel\}<\/Text>/);
  assert.match(header, /\[\[portions, lastMadeCell\]\]/, 'Only Serves and Last made stay in the card');
  const screen = readFileSync('src/screens/RecipeDetailScreen.tsx', 'utf8');
  assert.match(screen, /calories=\{headerCalories\(recipe\.nutrition\)/);
  const shopping = readFileSync('src/screens/ShoppingListDetailScreen.tsx', 'utf8');
  assert.match(shopping, /itemRecipeNames\(item, list\?\.recipeReferences\)/);
  assert.match(shopping, /styles\.recipeSource/);
});
