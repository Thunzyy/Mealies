import test from 'node:test';
import assert from 'node:assert/strict';
import { selectRecipeCategory, recipeCategoryGroups } from '../src/lib/recipeCategoryFilter';
import type { RecipeFilters } from '../src/hooks/useRecipes';

const advancedFilters: RecipeFilters = {
  categories: ['lunch', 'breakfast'], tags: ['weekday'], tools: ['oven'], foods: ['food-uuid'],
  maxPrepMinutes: 30, maxCookMinutes: 45,
};

test('duplicate translated meal shortcuts retain all server categories and filters', () => {
  const categories = [
    { id: 'en', name: 'Lunch', slug: 'lunch' },
    { id: 'fr', name: 'Déjeuner', slug: 'dejeuner' },
    { id: 'other', name: 'Lunch box', slug: 'lunch-box' },
    { id: 'repeat', name: 'Déjeuner', slug: 'dejeuner' },
  ];
  const before = structuredClone(categories);
  const groups = recipeCategoryGroups(categories, () => 'Déjeuner');
  assert.deepEqual(groups, [
    { label: 'Déjeuner', slugs: ['lunch', 'dejeuner'], icon: 'salad' },
    { label: 'Lunch box', slugs: ['lunch-box'] },
  ]);
  assert.deepEqual(categories, before);
  assert.deepEqual(selectRecipeCategory(advancedFilters, groups[0].slugs),
    { ...advancedFilters, categories: ['lunch', 'dejeuner'] });
  assert.deepEqual(advancedFilters.categories, ['lunch', 'breakfast']);
});

test('quick category replaces advanced multi-selection without clearing other filters or mutating them', () => {
  const before = structuredClone(advancedFilters);
  const result = selectRecipeCategory(advancedFilters, 'dinner-custom-slug');
  assert.deepEqual(result, { ...before, categories: ['dinner-custom-slug'] });
  assert.deepEqual(advancedFilters, before);
});

test('meal shortcut grouping ignores accents, hyphens and extra spaces without changing identities', () => {
  assert.deepEqual(recipeCategoryGroups([
    { id: 'a', name: 'Breakfast', slug: 'breakfast' },
    { id: 'b', name: 'Petit Déjeuner', slug: 'petit-dejeuner' },
    { id: 'c', name: 'petit  dejeuner', slug: 'custom' },
  ], () => 'Petit-déjeuner'), [
    { label: 'Petit-déjeuner', slugs: ['breakfast', 'petit-dejeuner', 'custom'], icon: 'croissant' },
  ]);
});

test('all types clears only categories and preserves ingredient/time restrictions', () => {
  const result = selectRecipeCategory(advancedFilters);
  assert.deepEqual(result, { ...advancedFilters, categories: [] });
  assert.deepEqual(advancedFilters.categories, ['lunch', 'breakfast']);
});

test('localized names do not merge category identities with the same translated label', () => {
  const first = selectRecipeCategory(advancedFilters, 'lunch');
  const second = selectRecipeCategory(first, 'dejeuner');
  assert.deepEqual(first.categories, ['lunch']);
  assert.deepEqual(second.categories, ['dejeuner']);
});
