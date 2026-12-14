import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { categoryMealIcon, mealIcon } from '../src/lib/categoryLabel';

const read = (path: string) => readFileSync(path, 'utf8');

test('each daily meal has its own glyph, from the entry type or a recognized category name', () => {
  assert.deepEqual(['breakfast', 'lunch', 'dinner', 'snack'].map(mealIcon), ['croissant', 'salad', 'soup', 'cookie']);
  assert.equal(mealIcon('dessert'), undefined);
  assert.equal(mealIcon('constructor'), undefined);
  assert.equal(categoryMealIcon('Petit-déjeuner'), 'croissant');
  assert.equal(categoryMealIcon('Dîner'), 'soup');
  assert.equal(categoryMealIcon('Collation'), 'cookie');
  assert.equal(categoryMealIcon('Lunch box'), undefined);
});

test('meals carry their glyph wherever they are named', () => {
  for (const path of ['src/components/PlanningDayMeals.tsx', 'src/components/TodayPlan.tsx', 'src/components/RandomWeekDialog.tsx',
    'src/components/WeekRecipeRow.tsx', 'src/components/MealTimeStepper.tsx']) assert.match(read(path), /<MealLabel /, path);
  for (const path of ['src/components/RecipeCard.tsx', 'src/screens/RecipeDetailScreen.tsx', 'src/components/RecipeFooter.tsx',
    'src/lib/recipeCategoryFilter.ts']) assert.match(read(path), /categoryMealIcon\(/, path);
});

test('recipe details: no divider under the last note, icons on tags and on the Ingredients / Tools tabs', () => {
  const screen = read('src/screens/RecipeDetailScreen.tsx');
  assert.match(screen, /style=\{\[styles\.note, i === recipe\.notes\.length - 1 && styles\.lastStep\]\}/);
  const footer = read('src/components/RecipeFooter.tsx');
  assert.match(footer, /<AppIcon name="tags"/);
  assert.match(footer, /categoryMealIcon\(item\.name\) \?\? 'tag'/);
  const tabs = read('src/components/RecipeIngredients.tsx');
  assert.match(tabs, /icon: 'carrot'/);
  assert.match(tabs, /icon: 'utensils'/);
});

test('cooking history lists events newest first and the recipe creation last, once every page is read', () => {
  const footer = read('src/components/RecipeFooter.tsx');
  assert.match(footer, /\.sort\(\(a, b\) => \(Date\.parse\(b\.timestamp\) \|\| 0\) - \(Date\.parse\(a\.timestamp\) \|\| 0\)\)/);
  assert.ok(footer.indexOf('{events.map(event =>') < footer.indexOf('page >= totalPages && recipe.dateAdded'));
});

test('timers start in step by step; the recipe page only shows a running countdown', () => {
  const screen = read('src/screens/RecipeDetailScreen.tsx');
  assert.match(screen, /\(timerSnapshot\.status === 'running' \|\| timerSnapshot\.status === 'paused'\) && <ActionButton icon="clock"/);
  assert.doesNotMatch(screen, /recipeDetail\.openTimer/);
});

test('the cooking page opens native AppSheet controls for both timer entry points', () => {
  const cook = read('src/components/CookModeModal.tsx');
  const root = read('src/navigation/RootNavigator.tsx');
  assert.match(root, /name="Cook" component=\{CookScreen\}/);
  assert.match(cook, /<CookPage visible=\{visible\}/);
  assert.match(cook, /<AppSheet visible title=\{controls/);
  assert.match(cook, /<CookTimerFloat[\s\S]*?onOpen=\{\(\) => setPanel\('timer'\)\}/);
  assert.match(cook, /icon="alarm"[\s\S]*?onPress=\{\(\) => setPanel\('timer'\)\}/);
  assert.doesNotMatch(cook, /TimerSheet|SHEET_HANDLE/);
});
