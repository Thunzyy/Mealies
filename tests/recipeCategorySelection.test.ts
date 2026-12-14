import test from 'node:test';
import assert from 'node:assert/strict';
import { recipeCategoryGroups } from '../src/lib/recipeCategoryFilter';
import { toggleRecipeCategoryGroup } from '../src/lib/recipeCategorySelection';

const categories = [
  { id: 'en-breakfast', name: 'Breakfast', slug: 'breakfast' },
  { id: 'en-dinner', name: 'Dinner', slug: 'dinner' },
  { id: 'en-lunch', name: 'Lunch', slug: 'lunch' },
  { id: 'fr-lunch', name: 'Déjeuner', slug: 'dejeuner' },
  { id: 'fr-breakfast', name: 'Petit Déjeuner', slug: 'petit-dejeuner' },
  { id: 'fr-dinner', name: 'Dîner', slug: 'diner' },
];
const french = new Map([['mealPlan.mealTypes.breakfast', 'Petit-déjeuner'], ['mealPlan.mealTypes.lunch', 'Déjeuner'], ['mealPlan.mealTypes.dinner', 'Dîner']]);
const english = new Map([['mealPlan.mealTypes.breakfast', 'Breakfast'], ['mealPlan.mealTypes.lunch', 'Lunch'], ['mealPlan.mealTypes.dinner', 'Dinner']]);
const fr = (key: string) => french.get(key) ?? key;
const en = (key: string) => english.get(key) ?? key;

test('six bilingual editor categories become three choices in both languages without changing server objects', () => {
  const before = structuredClone(categories);
  assert.deepEqual(recipeCategoryGroups(categories, fr).map(group => group.label), ['Petit-déjeuner', 'Dîner', 'Déjeuner']);
  assert.deepEqual(recipeCategoryGroups(categories, en).map(group => group.label), ['Breakfast', 'Dinner', 'Lunch']);
  assert.deepEqual(categories, before);
});

test('an explicit group toggle adds one category matching the visible language, retaining unrelated selections', () => {
  const custom = { id: 'custom', name: 'Family dinner', slug: 'family-dinner' };
  const french = recipeCategoryGroups(categories, fr)[2];
  const english = recipeCategoryGroups(categories, en)[2];
  assert.deepEqual(toggleRecipeCategoryGroup([custom], categories, french), [custom, categories[3]]);
  assert.deepEqual(toggleRecipeCategoryGroup([custom], categories, english), [custom, categories[2]]);
});

test('deselecting removes all selected aliases only in that group and never mutates the original draft', () => {
  const original = [categories[2], categories[3], categories[0]];
  const group = recipeCategoryGroups(categories, fr)[2];
  assert.deepEqual(toggleRecipeCategoryGroup(original, categories, group), [categories[0]]);
  assert.deepEqual(original, [categories[2], categories[3], categories[0]]);
  assert.deepEqual(toggleRecipeCategoryGroup([], [], group), []);
});
