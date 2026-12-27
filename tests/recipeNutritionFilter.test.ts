import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createNutritionIndex, hasNutritionFilters, matchesNutritionFilters, nutritionFilterCount, NUTRITION_FILTERS,
} from '../src/lib/recipeNutritionFilter';

test('limits compare Mealie per-serving values: energy, carbs and fat at most, protein at least', () => {
  const bowl = { calories: '450 kcal', proteinContent: '32 g', carbohydrateContent: '40', fatContent: '12,5 g' };
  assert.equal(matchesNutritionFilters(bowl, { maxCalories: 500 }), true);
  assert.equal(matchesNutritionFilters(bowl, { maxCalories: 300 }), false);
  assert.equal(matchesNutritionFilters(bowl, { minProtein: 30 }), true);
  assert.equal(matchesNutritionFilters(bowl, { minProtein: 40 }), false);
  assert.equal(matchesNutritionFilters(bowl, { maxCarbs: 40, maxFat: 20 }), true, 'limits are inclusive');
  assert.equal(matchesNutritionFilters(bowl, { maxCarbs: 40, maxFat: 10 }), false, 'every limit must hold');
  assert.equal(matchesNutritionFilters(bowl, {}), true);
});

test('missing or unreadable values never match a limit on that nutrient', () => {
  assert.equal(matchesNutritionFilters(null, { maxCalories: 900 }), false);
  assert.equal(matchesNutritionFilters({ calories: '' }, { maxCalories: 900 }), false);
  assert.equal(matchesNutritionFilters({ calories: 'about a lot' }, { maxCalories: 900 }), false);
  assert.equal(matchesNutritionFilters({ calories: '300 g' }, { maxCalories: 900 }), false, 'a wrong unit is not read as kcal');
  // A nutrient that is not filtered may be missing.
  assert.equal(matchesNutritionFilters({ calories: '300' }, { maxCalories: 500 }), true);
});

test('the four filters keep their order, units, icons and choices', () => {
  assert.deepEqual(NUTRITION_FILTERS.map(filter => [filter.key, filter.bound, filter.unit, filter.icon]), [
    ['maxCalories', 'max', 'kcal', 'flame'], ['minProtein', 'min', 'g', 'drumstick'],
    ['maxCarbs', 'max', 'g', 'wheat'], ['maxFat', 'max', 'g', 'droplet'],
  ]);
  assert.equal(nutritionFilterCount({ maxCalories: 500, maxFat: 10 }), 2);
  assert.equal(hasNutritionFilters({}), false);
  assert.equal(hasNutritionFilters({ minProtein: 20 }), true);
});

test('the index reads each recipe version once, a few at a time, and keeps only matching recipes', async () => {
  const reads: string[] = [];
  let active = 0; let peak = 0;
  const nutrition = new Map([['a', { calories: '400' }], ['b', { calories: '800' }], ['c', { calories: '450 kcal' }]]);
  const index = createNutritionIndex(async slug => {
    reads.push(slug); active++; peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 5));
    active--;
    return { id: `id-${slug}`, nutrition: nutrition.get(slug) };
  }, 2);
  const recipes = ['a', 'b', 'c'].map(slug => ({ id: `id-${slug}`, slug, updatedAt: '1' }));
  assert.deepEqual((await index.filter(recipes, { maxCalories: 500 })).map(recipe => recipe.slug), ['a', 'c']);
  assert.ok(peak <= 2, 'reads are limited in parallel');
  await index.filter(recipes, { maxCalories: 900 });
  assert.equal(reads.length, 3, 'a known version is not read again');
  await index.filter([{ ...recipes[0], updatedAt: '2' }], { maxCalories: 900 });
  assert.equal(reads.length, 4, 'an edited recipe is read again');
  assert.deepEqual(await index.filter(recipes, {}), recipes, 'no limit, no read');
  assert.equal(reads.length, 4);
});

test('a failed read makes the filtering fail instead of hiding the recipe, and is retried next time', async () => {
  let fail = true;
  const index = createNutritionIndex(async slug => {
    if (fail) throw new Error('offline');
    return { id: `id-${slug}`, nutrition: { calories: '200' } };
  });
  const recipes = [{ id: 'id-a', slug: 'a', updatedAt: '1' }];
  await assert.rejects(index.filter(recipes, { maxCalories: 500 }));
  fail = false;
  assert.deepEqual((await index.filter(recipes, { maxCalories: 500 })).map(recipe => recipe.slug), ['a']);
  // A slug that now names another recipe is never used for this one.
  const moved = createNutritionIndex(async () => ({ id: 'other', nutrition: { calories: '100' } }));
  await assert.rejects(moved.filter(recipes, { maxCalories: 500 }));
});

test('nutrition limits are offered in the filter page, shown as removable chips and applied to every recipe list', async () => {
  const { readFileSync } = await import('node:fs');
  const modal = readFileSync('src/components/RecipeFilterModal.tsx', 'utf8');
  assert.match(modal, /<Section title=\{t\('nutritionFilter.title'\)\}>/);
  assert.match(modal, /active=\{value === option\} onPress=\{\(\) => selectLimit\(key, option\)\}/);
  assert.match(modal, /const draftCount = activeFilterTotal\(draft\) \+ Number\(draftFavorites\);/);
  const chips = readFileSync('src/components/ActiveFilterChips.tsx', 'utf8');
  assert.match(chips, /onPress=\{\(\) => onRemove\(filter\.key, ''\)\}/);
  const hook = readFileSync('src/hooks/useRecipes.ts', 'utf8');
  assert.match(hook, /const timed = hasDeviceFilters\(f\);/);
  assert.equal(hook.match(/await applyDeviceFilters\(data\.items, f\)/g)?.length, 2, 'first read and quiet re-check');
  const screen = readFileSync('src/screens/RecipesScreen.tsx', 'utf8');
  assert.match(screen, /const items = await applyDeviceFilters\(data\.items, filters\);/);
  assert.match(screen, /hasDeviceFilters\(filters\)\s*\? recipes\[Math\.floor\(Math\.random\(\) \* recipes\.length\)\]/);
  for (const file of ['src/screens/RecipesScreen.tsx', 'src/screens/CookbookDetailScreen.tsx']) {
    assert.match(readFileSync(file, 'utf8'), /if \(isLimitFilterKey\(key\)\) \{/, file);
  }
  for (const lang of ['fr', 'en', 'de', 'es', 'pt']) {
    const section = JSON.parse(readFileSync(`src/i18n/locales/${lang}.json`, 'utf8')).nutritionFilter;
    for (const key of ['calories', 'protein', 'carbs', 'fat']) assert.ok(section[key]?.includes('{{value}}'), `${lang}.${key}`);
  }
});

test('cards and overlapping filters share one read per version and one concurrency limit', async () => {
  const recipes = ['a', 'b', 'c', 'd'].map(slug => ({ id: slug, slug, updatedAt: '1' }));
  const reads: string[] = [];
  let active = 0;
  let peak = 0;
  const index = createNutritionIndex(async slug => {
    reads.push(slug);
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    active--;
    return { id: slug, nutrition: { calories: '200' } };
  }, 2);
  const reverse = [...recipes].reverse();
  const [, first, second] = await Promise.all([
    index.read(recipes[0]),
    index.filter(recipes, { maxCalories: 500 }),
    index.filter(reverse, { maxCalories: 300 }),
  ]);
  assert.deepEqual(first, recipes);
  assert.deepEqual(second, reverse);
  assert.equal(peak, 2);
  assert.deepEqual(reads.sort(), ['a', 'b', 'c', 'd']);
});
