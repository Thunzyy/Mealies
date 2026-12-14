import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('recipe cards never crop Mealie\'s already cropped tiny image: only the square compact thumbnail uses it', () => {
  const card = readFileSync('src/components/RecipeCard.tsx', 'utf8');
  assert.match(card, /recipeImageUrl\(serverUrl, recipe\.id, recipe\.image, variant === 'compact' \? 'tiny' : 'min'\)/);
  assert.match(card, /compactImage: \{ width: 72, height: 72/, 'the tiny image is square, as this thumbnail');
  assert.match(readFileSync('src/components/WeekRecipeRow.tsx', 'utf8'), /recipeImageUrl\(serverUrl, recipe\.id, recipe\.image, compact \? 'tiny' : 'min'\)/);
  assert.match(readFileSync('src/components/TodayPlan.tsx', 'utf8'), /recipeImageUrl\(serverUrl, recipe\.id, recipe\.image, 'min'\)/);
});
