import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TAB_BAR_PAD, tabAtX } from '../src/lib/glassTabs';

const read = (path: string) => readFileSync(path, 'utf8');

test('the finger position picks a tab, clamped to the bar, fractional between two tabs', () => {
  const width = 500 + TAB_BAR_PAD * 2; // five tabs of 100 points
  assert.equal(tabAtX(TAB_BAR_PAD + 50, width, 5), 0);
  assert.equal(tabAtX(TAB_BAR_PAD + 250, width, 5), 2);
  assert.equal(tabAtX(TAB_BAR_PAD + 300, width, 5), 2.5);
  assert.equal(tabAtX(-40, width, 5), 0);
  assert.equal(tabAtX(9999, width, 5), 4);
});

test('the floating bar stays opaque and ticks when the tab changes', () => {
  const bar = read('src/components/GlassTabBar.tsx');
  assert.match(bar, /expo-glass-tabs by David Mokos \(MIT/);
  assert.match(bar, /backgroundColor: colors\.tabBar/);
  for (const component of ['GlassTabBar', 'CloseButton', 'ActionButton', 'controls/PillButton', 'controls/IconButton', 'settings/AppearanceSettings']) {
    assert.doesNotMatch(read('src/components/' + component + '.tsx'), /GlassView|ButtonGlass|Liquid Glass|expo-glass-effect/, component);
  }
  assert.match(bar, /Gesture\.Race\(pan, tap\)/);
  assert.match(bar, /scheduleOnRN\(tabChangeHaptic\)/, 'A tick at each tab while scrubbing');
  assert.match(bar, /accessibilityRole="tab"/);
  const tabs = read('src/components/MobileTabBar.tsx');
  assert.match(tabs, /navigation\.navigate\(route\.name, route\.params\);\r?\n\s*tabChangeHaptic\(\);/, 'A tick on every change of tab');
  assert.match(tabs, /if \(selected \|\| event\.defaultPrevented\) return;/);
});

test('What can I make has no circle behind its section icons, and expanded cards show meal glyphs', () => {
  const suggestions = read('src/components/RecipeSuggestionsSheet.tsx');
  assert.doesNotMatch(suggestions, /sectionIcon/);
  const card = read('src/components/RecipeCard.tsx');
  assert.match(card, /<View style=\{styles\.photoBadge\}>\{categoryIcon \? <AppIcon name=\{categoryIcon\}/);
  assert.match(card, /<AppIcon name=\{tag\.icon\} size=\{14\}/);
  assert.match(card, /categoryMealIcon\(name\) \?\? 'tag'/);
});

test('scrolling down shrinks the bar to its icons, scrolling up or near the top restores it', async () => {
  const { minimizeAfterScroll, MINIMIZE_TOP } = await import('../src/lib/glassTabs');
  assert.deepEqual(minimizeAfterScroll(0, 10, 2000), { y: 10, target: 0 }, 'Near the top the labels show');
  assert.deepEqual(minimizeAfterScroll(100, 140, 2000), { y: 140, target: 1 });
  assert.deepEqual(minimizeAfterScroll(140, 100, 2000), { y: 100, target: 0 });
  assert.deepEqual(minimizeAfterScroll(100, 102, 2000), { y: 102, target: null }, 'Jitter keeps the current size');
  assert.deepEqual(minimizeAfterScroll(2000, 2080, 2000), { y: 2000, target: null }, 'The bounce past the end flips nothing');
  assert.ok(MINIMIZE_TOP > 0);
});

test('every tab screen feeds its main list to the minimize, which follows reduced motion', () => {
  for (const screen of ['RecipesScreen', 'RecipeDetailScreen', 'MealPlanScreen', 'ShoppingListsScreen', 'ShoppingListDetailScreen', 'CookbooksScreen', 'CookbookDetailScreen', 'SettingsScreen']) {
    const source = read(`src/screens/${screen}.tsx`);
    assert.match(source, /const onTabBarScroll = useTabBarScroll\(\);/, screen);
    assert.match(source, /onTabBarScroll/, screen);
    assert.match(source, /scrollEventThrottle=\{16\}/, screen);
  }
  const minimize = read('src/navigation/tabBarMinimize.tsx');
  assert.match(minimize, /const goal = state\.reducedMotion \? 0 : next;/);
  assert.match(read('src/navigation/RootNavigator.tsx'), /<TabBarMinimizeProvider>\r?\n\s*<Tab\.Navigator/);
  const bar = read('src/components/GlassTabBar.tsx');
  assert.match(bar, /\[TAB_BAR_HEIGHT, MINIMIZED_HEIGHT\]/);
  assert.match(bar, /useEffect\(\(\) => \{ setTabBarMinimized\(minimize, 0\); \}, \[screenKey, minimize\]\);/, 'Another screen shows the labels again');
});
