import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

test('returning to the Shopping tab checks lists quietly and keeps them on screen', () => {
  const hook = read('src/hooks/useShoppingLists.ts');
  assert.match(hook, /const refresh = useCallback\(async \(quiet = false\) =>/);
  assert.match(hook, /const keep = quiet && listsRef\.current\.length > 0;\s+if \(!keep\) \{ setLoading\(true\); setError\(null\); \}/);
  assert.match(hook, /JSON\.stringify\(previous\) === JSON\.stringify\(data\.items\) \? previous : data\.items/);
  assert.match(hook, /if \(!keep\) setError\(/);
  const screen = read('src/screens/ShoppingListsScreen.tsx');
  assert.match(screen, /void refresh\(true\); return;/);
  assert.match(screen, /restoreShoppingPreference\(AsyncStorage, preferenceKey, \(\) => refresh\(true\),/);
  // Pull to refresh still shows its spinner.
  assert.match(screen, /onRefresh=\{\(\) => \{ setRefreshing\(true\); void refresh\(\).finally/);
  assert.match(screen, /refreshing=\{refreshing\}/);
});

test('returning to the Cookbooks tab checks quietly after the first load', () => {
  const hook = read('src/hooks/useCookbooks.ts');
  assert.match(hook, /const keep = quiet && loaded\.current;/);
  assert.match(hook, /if \(read === latestRead\.current && !keep\) setError\(/);
  const screen = read('src/screens/CookbooksScreen.tsx');
  assert.match(screen, /useFocusEffect\(React\.useCallback\(\(\) => \{ void refresh\(true\); \}, \[refresh\]\)\)/);
  assert.match(screen, /onRefresh=\{\(\) => \{ setRefreshing\(true\); void refresh\(\).finally/);
  assert.match(screen, /refreshing=\{refreshing\}/);
});

test('coming back to a recipe keeps portions, checks and rating unless the recipe changed', () => {
  const detail = read('src/screens/RecipeDetailScreen.tsx');
  const load = detail.slice(detail.indexOf('  const load = useCallback'), detail.indexOf('}, [slug, t]);'));
  assert.match(load, /const quiet = loadedSlug\.current === slug && shownRecipe\.current !== null;/);
  assert.match(load, /if \(previous && JSON\.stringify\(previous\) === JSON\.stringify\(data\)\) return;/);
  assert.match(load, /if \(!previous\) setServings\(1\);/);
  assert.match(detail, /if \(preview\?\.id\) void loadPersonalRating\(preview\.id\);\s+\}, \[preview\?\.id, loadPersonalRating\]\);/);
  assert.match(load, /sequence === loadSequence\.current && !quiet\) setError\(/);
});

test("today's cards neither flicker nor disappear on a tab return", () => {
  const card = read('src/components/TodayPlan.tsx');
  assert.match(card, /setEntries\(previous => JSON\.stringify\(previous\) === JSON\.stringify\(next\) \? previous : next\)/);
  assert.doesNotMatch(card, /setEntries\(undefined\)/);
});

test('returning to a recipe or to the Recipes tab reads again only after a recipe write here or a few minutes', () => {
  const detail = read('src/screens/RecipeDetailScreen.tsx');
  assert.match(detail, /if \(quiet && checked\?\.slug === slug && checked\.revision === revision && startedAt - checked\.at < RECIPE_RECHECK_MS\) return;/);
  const hook = read('src/hooks/useRecipes.ts');
  assert.match(hook, /if \(checked && checked\.revision === revision && startedAt - checked\.at < RECIPES_RECHECK_MS\) return;/);
  const screen = read('src/screens/RecipesScreen.tsx');
  assert.match(screen, /useFocusEffectBesideSheets\(React\.useCallback\(\(\) => \{ void ensureCategories\(\); \}, \[ensureCategories\]\)\)/);
  assert.match(screen, /\}, typing \? 400 : 0\);/, 'Favorites-only search waits for a typing pause');
});
