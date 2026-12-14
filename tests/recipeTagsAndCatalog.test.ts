import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNutritionIndex } from '../src/lib/recipeNutritionFilter';

const read = (path: string) => readFileSync(path, 'utf8');

test('a card reads its recipe nutrition once per version, shared by concurrent cards', async () => {
  const reads: string[] = [];
  const index = createNutritionIndex(async slug => { reads.push(slug); return { id: 'id-' + slug, nutrition: { calories: '420' } }; });
  const recipe = { id: 'id-a', slug: 'a', updatedAt: '1' };
  assert.equal(index.peek(recipe), undefined);
  const [first, second] = await Promise.all([index.read(recipe), index.read(recipe)]);
  assert.deepEqual(first, { calories: '420' });
  assert.equal(second, first);
  assert.deepEqual(reads, ['a']);
  assert.deepEqual(index.peek(recipe), { calories: '420' });
  // An edit in Mealie changes the version and is read again.
  await index.read({ ...recipe, updatedAt: '2' });
  assert.deepEqual(reads, ['a', 'a']);
});

test('a failed or mismatched nutrition read is not remembered', async () => {
  let fail = true;
  const index = createNutritionIndex(async slug => {
    if (fail) throw new Error('offline');
    return { id: 'id-' + slug, nutrition: undefined };
  });
  const recipe = { id: 'id-b', slug: 'b' };
  await assert.rejects(index.read(recipe));
  assert.equal(index.peek(recipe), undefined);
  fail = false;
  assert.equal(await index.read(recipe), null);
  await assert.rejects(index.read({ id: 'other', slug: 'b', updatedAt: 'x' }));
});

test('visible cards pair time with energy and expanded cards keep the remaining nutrients', () => {
  const card = read('src/components/RecipeCard.tsx');
  assert.match(read('src/screens/RecipesScreen.tsx'), /loadCalories=\{visibleIds.has\(item.id\)\}/);
  assert.match(card, /useCardNutrition\(recipe, loadCalories \?\? isExpanded\)/);
  assert.match(card, /icon: 'clock', label: compactDuration\(duration\)[\s\S]*icon: 'flame'/);
  assert.match(card, /<PlanningEntryNutrition values=\{nutrients.filter\(item => item !== energy\)\} \/>/);
  assert.match(card, /recipe.name, category, duration, summary.length \? spoken\(summary\)/);
});

test('quick tags commit a changed selection only from Apply, never on a toggle or dismissal', () => {
  const row = read('src/components/RecipeTypeFilter.tsx');
  assert.match(row, /<AppSheet visible=\{tagsOpen\}/);
  assert.doesNotMatch(row, /DropdownMenu|tagAnchor/);
  assert.match(row, /setDraft\(\[\.\.\.tags.selected\]\)/);
  assert.match(row, /selected=\{draft\} onToggle=\{toggleTag\}/);
  assert.match(row, /onClose=\{\(\) => setDraft\(null\)\}/);
  assert.match(row, /confirm=\{\{[\s\S]*onPress: applyTags/);
  assert.equal(row.match(/tags\.onApply\(/g)?.length, 1);
  assert.match(row, /draft\.some\(slug => !tags.selected.includes\(slug\)\)[\s\S]*tags.onApply\(draft\)/);
  assert.match(row, /serverTagChoices\(tags\.options\)/);
  const screen = read('src/screens/RecipesScreen.tsx');
  assert.match(screen, /<ActiveFilterChips filters=\{\{ \.\.\.filters, tags: \[\] \}\}/);
  assert.match(screen, /tags=\{\{ options: options\.tags, selected: filters\.tags/);
  assert.match(screen, /onApply: tags => applyShortcut\(\{ \.\.\.filters, tags \}\)/);
});

test('only pull-to-refresh drives the native refresh control and a short category keeps the shortcut position', () => {
  const screen = read('src/screens/RecipesScreen.tsx');
  assert.match(screen, /onRefresh=\{favoritesOnly \? undefined : pullToRefresh\}\s+refreshing=\{refreshing\}/);
  assert.equal(screen.match(/setRefreshing\(true\)/g)?.length, 1);
  assert.match(screen, /const pullToRefresh = async .*\s+setRefreshing\(true\);\s+try \{ await refresh\(\); \} finally \{ setRefreshing\(false\); \}/);
  assert.match(screen, /onSelect=\{slug => applyShortcut\(selectRecipeCategory\(filters, slug\)\)\}/);
  assert.match(screen, /setFilterMinHeight\(visibleBottom.current\)/);
  assert.match(screen, /minHeight: filterMinHeight/);
});

test('editing a recipe lists its tags with a cross that removes them, and offers the others to add', () => {
  const edit = read('src/screens/RecipeEditScreen.tsx');
  assert.match(edit, /selected icon="x" iconAfter[^\n]*\n[^\n]*t\('recipeEdit\.removeTag'/);
  assert.match(edit, /onPress=\{\(\) => setSelectedTags\(prev => prev\.filter\(sel => sel\.slug !== tag\.slug\)\)\}/);
  assert.match(edit, /t\('recipeEdit\.addExistingTag'/);
  for (const lang of ['fr', 'en', 'de', 'es', 'pt']) {
    const locale = JSON.parse(read(`src/i18n/locales/${lang}.json`));
    for (const key of ['removeTag', 'addExistingTag', 'noSelectedTags', 'availableTags']) assert.ok(locale.recipeEdit[key], `${lang}.recipeEdit.${key}`);
    for (const key of ['tagsQuick', 'tagsWithCount', 'tagsQuickHint']) assert.ok(locale.recipes[key], `${lang}.recipes.${key}`);
  }
});

test('settings data lists grow while scrolling, with selection actions pinned at the bottom', () => {
  const catalog = read('src/components/settings/DataCatalog.tsx');
  assert.doesNotMatch(catalog, /DataPager/);
  assert.match(catalog, /filtered\.slice\(0, shown\)/);
  assert.match(catalog, /onEndReached=\{mode === 'list' \|\| mode === 'recipes' \? showMore : undefined\}/);
  assert.match(catalog, /footer=\{selectionBar\}/);
  const dialog = read('src/components/FormDialog.tsx');
  assert.match(dialog, /layoutMeasurement\.height \+ contentOffset\.y >= contentSize\.height - END_DISTANCE/);
  // A list too short to scroll still asks for more.
  assert.match(dialog, /height < scrollHeight\.current \+ END_DISTANCE/);
});

test('category and tag actions stay above the catalogue with no duplicate cancel row', () => {
  const catalog = read('src/components/settings/DataCatalog.tsx');
  const sheet = catalog.slice(catalog.indexOf('{actionItem && <AppSheet'), catalog.indexOf('</AppSheet>'));
  assert.match(catalog, /return kind === 'categories' \|\| kind === 'tags'/);
  assert.match(catalog, /belowSheet=\{organizer\}/);
  assert.match(catalog, /kind === 'tags' \? 'tag' : 'grid'/);
  assert.match(sheet, /onClose=\{\(\) => setActionItemId\(undefined\)\}/);
  assert.match(sheet, /showRecipes\(actionItem\)[\s\S]+editItem\(actionItem\)[\s\S]+confirmDelete\(\[actionItem\.id\]\)/);
  assert.doesNotMatch(sheet, /t\.cancel/);
  assert.match(read('src/components/MealieProfileSection.tsx'), /useIsFocused\(\) \|\| stillHere\(\)/);
});
