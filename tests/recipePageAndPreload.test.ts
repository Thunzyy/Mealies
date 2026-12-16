import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PRELOAD_DELAY, tabsToPreload } from '../src/lib/tabPreload';

const read = (path: string) => readFileSync(path, 'utf8');

test('after launch the other tabs are preloaded one by one, never the one shown and never at once', () => {
  const routes = [{ key: 'r', name: 'Recipes' }, { key: 'm', name: 'MealPlan' }, { key: 's', name: 'Shopping' }];
  assert.deepEqual(tabsToPreload(routes, 'm'), ['Recipes', 'Shopping']);
  assert.ok(PRELOAD_DELAY >= 1000, 'Launch keeps its speed: nothing preloads during the first second');
  const preloader = read('src/navigation/TabPreloader.tsx');
  assert.match(preloader, /navigation\.preload\(name\), PRELOAD_DELAY \+ index \* PRELOAD_STEP/);
  assert.match(read('src/navigation/RootNavigator.tsx'), /<TabPreloader state=\{props\.state\} navigation=\{props\.navigation\} \/>/);
  assert.match(read('src/screens/CookbooksScreen.tsx'), /useEffect\(\(\) => \{ void refresh\(true\); \}, \[refresh\]\);/, 'A preloaded Books tab reads its books');
});

test('recipe nutrition lists fiber with the macros and shows the portion count', () => {
  const card = read('src/components/RecipeDeclaredNutrition.tsx');
  assert.match(card, /const side = \[\.\.\.macros, \.\.\.others\];/);
  assert.doesNotMatch(card, /below.map/);
  assert.match(card, /<Text style=\{styles\.count\}/);
  assert.match(card, /\{servings\}\r?\n\s*<\/Text>/);
  assert.doesNotMatch(card, />\s*\{servings === 1 \? t\('nutrition\.perServing'\)/, 'The phrase is only spoken');
});

test('planning day chips keep the screen margin; the sheet header stays above a body that never stretches', () => {
  assert.match(read('src/screens/MealPlanScreen.tsx'), /dayStrip: \{ flexDirection: 'row', paddingHorizontal: layout\.screenInset,/);
  const sheet = read('src/components/AppSheet.tsx');
  assert.match(sheet, /<View collapsable=\{false\} \/>\s*<SheetHeader/);
  assert.doesNotMatch(sheet, /stickyHeaderIndices/);
});

test('empty states, such as What can I make without a match, show a bare icon without a tile', () => {
  const empty = read('src/components/controls/EmptyCard.tsx');
  assert.match(empty, /<AppIcon name=\{icon\} size=\{44\} color=\{colors\.textSecondary\} \/>/, 'a page empty state draws its icon bare');
  const style = empty.slice(empty.indexOf('  icon: {'), empty.indexOf('\n', empty.indexOf('  icon: {')));
  assert.ok(style.length > 0);
  assert.doesNotMatch(style, /backgroundColor|borderRadius|borderWidth/);
  for (const screen of ['RecipesScreen', 'CookbooksScreen', 'ShoppingListsScreen']) {
    assert.match(read(`src/screens/${screen}.tsx`), /<EmptyCard placement="page"/, screen);
  }
});
