import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextMealSlot, openingIndex, todaySlots } from '../src/lib/todayPlan';
import type { CreateMealPlanEntry, MealPlanEntry, MealPlanEntryType } from '../src/types';

const entry = (id: number, entryType: MealPlanEntryType, title = ''): MealPlanEntry => ({ id, groupId: 'g', householdId: 'h', userId: 'u', date: '2026-12-09', entryType, title });

test('the next meal follows fixed meal hours', () => {
  assert.equal(nextMealSlot(7), 'breakfast');
  assert.equal(nextMealSlot(9), 'breakfast');
  assert.equal(nextMealSlot(10), 'lunch');
  assert.equal(nextMealSlot(13), 'lunch');
  assert.equal(nextMealSlot(14), 'dinner');
  assert.equal(nextMealSlot(23), 'dinner');
});

test('today always has its four slots, older entry types after them, and the row opens on the next meal', () => {
  const slots = todaySlots([entry(1, 'dinner', 'Soup'), entry(2, 'dinner', 'Bread'), entry(3, 'dessert', 'Tart')]);
  assert.deepEqual(slots.map(slot => slot.type), ['breakfast', 'lunch', 'dinner', 'snack', 'dessert']);
  assert.deepEqual(slots[2].entries.map(item => item.id), [1, 2], 'a slot keeps every item, the card shows +1');
  assert.equal(slots[0].entries.length, 0, 'an empty slot gets the add card');
  assert.equal(openingIndex(slots, 8), 0);
  assert.equal(openingIndex(slots, 12), 1);
  assert.equal(openingIndex(slots, 20), 2);
});

test('Today cards keep their dimensions and attribution, never write on open and keep meal changes separate', () => {
  const card = readFileSync('src/components/TodayPlan.tsx', 'utf8');
  assert.match(card, /^\/\/ Adapted from .+ \(https:\/\/github\.com\/[\w.-]+\/[\w.-]+\)/);
  assert.match(card, /const CARD_WIDTH = 172;/);
  assert.match(card, /card: \{ width: CARD_WIDTH, minHeight: 244, flexGrow: 1, borderRadius: 22, overflow: 'hidden' \}/, 'larger text grows the cards, never cuts their bottom line');
  assert.doesNotMatch(card, /height: 244/);
  assert.match(card, /photo: \{ width: CARD_WIDTH, height: 164 \}/);
  assert.match(card, /if \(!reduceMotion\) scale\.set\(withSpring\(to, SPRING\)\)/, 'no press dip under Reduce Motion');
  assert.doesNotMatch(card, /api\.(update|deleteRecipe|replaceRecipe)/, 'removing a meal never changes its recipe');
  assert.match(card, /<MealLabel /, 'each slot names its meal with its glyph');
});

test("an empty Today card opens Planning's add sheet on Recipes, on today and that meal, and writes only the explicit choice", () => {
  const card = readFileSync('src/components/TodayPlan.tsx', 'utf8');
  const recipes = readFileSync('src/screens/RecipesScreen.tsx', 'utf8');
  const sheet = readFileSync('src/hooks/usePlanningAdd.tsx', 'utf8');
  assert.match(card, /const planningAdd = usePlanningAdd\(\{ entries: entries \?\? \[\], addEntry, replaceEntry, refresh: read \}\);/);
  assert.match(card, /if \(destination\) planningAdd\.openAdd\(day, destination\);/, 'the sheet opens on today and the tapped meal');
  assert.match(card, /\{planningAdd\.sheet\}/);
  assert.equal(card.match(/api\.createMealPlan\(/g)?.length, 1, 'both actions use the same write');
  assert.match(card, /setEntries\(withoutPending\);\r?\n\s+throw cause;/, 'a refused meal disappears again and the sheet offers a retry');
  assert.doesNotMatch(recipes, /navigate\('MealPlan', \{ add:/, 'adding no longer leaves Recipes for Planning');
  assert.match(readFileSync('src/screens/MealPlanScreen.tsx', 'utf8'), /usePlanningAdd\(\{ entries, addEntry, refresh \}\)/, 'Planning uses the same sheet');
  assert.match(sheet, /export function usePlanningAdd/);
});

test('an empty Today card says Add recipe with a plus and offers a random draw; a planned one shows time and kcal with their glyphs', () => {
  const card = readFileSync('src/components/TodayPlan.tsx', 'utf8');
  assert.match(card, /<AppIcon name="plus" size=\{26\}/);
  assert.match(card, /\{t\('recipes\.today\.addRecipe'\)\}/);
  assert.match(card, /<IconButton icon="dice" busy=\{drawing\} label=\{t\('recipes\.today\.random', \{ meal \}\)\} onPress=\{\(\) => onDraw\(type\)\} \/>/);
  assert.match(card, /icon: 'clock' as const/, 'the same clock as recipe cards');
  assert.match(card, /icon: 'flame' as const, value: kcal, spoken: t\('recipeHeader.caloriesSpoken'/);
  assert.match(card, /const nutrition = usePlanningNutrition\(entries \?\? \[\], true\);/, "Mealie's own per-serving kcal, read, never estimated");
  const sheet = readFileSync('src/hooks/usePlanningAdd.tsx', 'utf8');
  assert.doesNotMatch(sheet, /if \(draw\) void handleRandom/, 'the dice no longer opens the manual picker');
  assert.match(sheet, /onPress=\{drawRandom\}/, 'the manual picker keeps its own draw and preview');
  for (const locale of ['en', 'fr', 'de', 'es', 'pt']) {
    const today = JSON.parse(readFileSync(`src/i18n/locales/${locale}.json`, 'utf8')).recipes.today;
    for (const key of ['title', 'cook', 'addRecipe', 'random', 'reroll', 'noAlternative', 'library']) assert.ok(today[key], `${locale}: recipes.today.${key}`);
    assert.equal(today.plan, undefined, `${locale}: the former Plan label is gone`);
  }
  assert.match(readFileSync('src/screens/RecipesScreen.tsx', 'utf8'), /accessibilityRole="header">\{t\('recipes\.today\.library'\)\}/,
    'Your library separates the plan from the recipes');
});

test('Recipes keeps its title on top, above Today and Your library', () => {
  const screen = readFileSync('src/screens/RecipesScreen.tsx', 'utf8');
  const title = screen.indexOf("<ScreenHeading title={t('navigation.recipes')} variant=\"compact\" />");
  assert.ok(title > 0 && title < screen.indexOf('<FlatList'), 'the title sits above the scrolling list');
  assert.ok(screen.indexOf('<TodayPlan') < screen.indexOf("{t('recipes.today.library')}"), 'Today, then Your library');
});

test('a Today card never cuts its time or kcal: each fact stays whole and wraps to the next line', () => {
  const card = readFileSync('src/components/TodayPlan.tsx', 'utf8');
  assert.match(card, /facts: \{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 \}/);
  assert.match(card, /fact: \{ flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%' \}/);
  assert.doesNotMatch(card.slice(card.indexOf('  fact: {')), /^ {2}fact: \{[^}]*flexShrink/m);
});

test('saved notes and recipes share the long press menu, with Open and Cook only for recipes', () => {
  const page = readFileSync('src/components/TodayPlan.tsx', 'utf8');
  assert.match(page, /onPress=\{open\} onLongPress=\{recipe \|\| first.id >= 0 \? .*onMenu/);
  assert.match(page, /onAccessibilityAction=.*'cook'.*cook\(\)/);
  assert.doesNotMatch(page, /AppAlert\.alert\(t\('mealPlan\.removeFromPlanTitle'/);
  assert.match(page, /const removeFromPlan = async [\s\S]*await api\.deleteMealPlan\(id, target\.entry\);\s+setEntries\(list => list\?\.filter\(entry => entry\.id !== id\)\)/);
  assert.match(page, /target\.entry\.id >= 0 && <CardRow icon="calendar-minus"/);
  const menu = page.slice(page.indexOf('<AppSheet'), page.indexOf('</AppSheet>'));
  assert.match(menu, /title=\{target.name\} onClose=\{cancel\}/);
  assert.match(menu, /menuRecipe && <>[\s\S]*props.onOpen\([\s\S]*props.onCook\([\s\S]*<\/>\}[\s\S]*first=\{!menuRecipe\}[\s\S]*onPress=\{removeFromPlan\}[\s\S]*common.cancel.*onPress=\{cancel\}/);
  for (const language of ['fr', 'en', 'de', 'es', 'pt']) {
    const labels = JSON.parse(readFileSync('src/i18n/locales/' + language + '.json', 'utf8'));
    for (const text of [labels.recipes.today.open, labels.recipeHeader.cook, labels.recipePlan.replaceShort]) {
      assert.ok(text && !text.includes('{{'), language);
    }
  }
});

test('Today replaces in the same picker as Add, keeping the original slot', () => {
  const page = readFileSync('src/components/TodayPlan.tsx', 'utf8');
  const picker = readFileSync('src/hooks/usePlanningAdd.tsx', 'utf8');
  assert.match(page, /planningAdd\.openReplace\(target\.entry\)/);
  assert.match(page, /await api\.replaceMealPlanContent\(entry, \{ recipeId: change.recipe.id \},/);
  assert.match(page, /item\.id === entry\.id \? updated : item/);
  assert.equal(picker.match(/<AppSheet /g)?.length, 1);
  assert.match(picker, /matches\.filter\(recipe => recipe\.id !== originalId\)/);
  assert.match(picker, /replacement \? type !== addMealType/);
  assert.match(picker, /!replacement && <PlanningRepeat/);
});

test('Today dice adds once without a picker, ignores stale draws and releases the slot after failure', async () => {
  const page = readFileSync('src/components/TodayPlan.tsx', 'utf8');
  const source = page.slice(page.indexOf('  const draw = async'), page.indexOf('  const nutrition ='));
  const day = '2026-12-12';
  let today = day, reject = true, alerts = 0, buzzes = 0, reads = 0;
  let recipe: { id: string } | null = { id: 'random' };
  const writes: string[] = [];
  const draw: (meal: string) => Promise<void> = vm.runInNewContext(ts.transpileModule(source + '\ndraw;', {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    day, MEAL_DESTINATIONS: ['dinner', 'snack'], draws: { current: new Set() }, setDrawing() {},
    formatCivilDate: () => today, drawMealRecipe: async () => recipe, serverUrl: '', token: '',
    addEntry: async (data: CreateMealPlanEntry) => { writes.push(JSON.stringify(data)); if (reject) throw new Error('offline'); },
    successHaptic: () => buzzes++, AppAlert: { alert: () => alerts++ }, t: (key: string) => key, read: () => reads++,
  });
  await Promise.all([draw('dinner'), draw('dinner')]);
  assert.deepEqual(writes, [JSON.stringify({ date: day, entryType: 'dinner', recipeId: 'random' })]);
  assert.deepEqual([alerts, reads, buzzes], [1, 1, 0]);
  reject = false;
  await draw('dinner');
  assert.equal(buzzes, 1);
  const stale = draw('snack');
  today = '2026-12-13';
  await stale;
  today = day;
  recipe = null;
  await draw('snack');
  assert.deepEqual([writes.length, alerts, buzzes], [2, 2, 1]);
});
test('reroll excludes the current recipe and replaces only the existing entry once', async () => {
  const page = readFileSync('src/components/TodayPlan.tsx', 'utf8');
  const source = page.slice(page.indexOf('  const draw = async'), page.indexOf('  const nutrition ='));
  const meal = { ...entry(12, 'dinner'), recipeId: 'original' };
  const writes: unknown[] = [];
  let available = true;
  const alerts: string[] = [];
  const draw: (type: string, entry: MealPlanEntry) => Promise<void> = vm.runInNewContext(ts.transpileModule(source + '\ndraw;', {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    day: meal.date, MEAL_DESTINATIONS: ['dinner'], draws: { current: new Set() }, setDrawing() {},
    formatCivilDate: () => meal.date, successHaptic() {}, t: (key: string) => key,
    drawMealRecipe: async (_type: string, _current: unknown, exclude: string) => {
      assert.equal(exclude, 'original');
      return available ? { id: 'alternative' } : null;
    },
    replaceEntry: async (target: MealPlanEntry, change: { recipe: { id: string } }) => {
      writes.push([target.id, change.recipe.id]);
    },
    addEntry: () => assert.fail('Must not create a second entry'), read: () => assert.fail('Unexpected error'),
    AppAlert: { alert: (message: string) => alerts.push(message) },
  });
  await Promise.all([draw('dinner', meal), draw('dinner', meal)]);
  assert.deepEqual(writes, [[12, 'alternative']]);
  available = false;
  await draw('dinner', meal);
  assert.deepEqual(alerts, ['recipes.today.noAlternative']);
  assert.equal(writes.length, 1);
});

test('Remove from plan writes immediately, blocks a second tap and only reports errors', async () => {
  const page = readFileSync('src/components/TodayPlan.tsx', 'utf8');
  const source = page.slice(page.indexOf('  const removeFromPlan ='), page.indexOf('  const opensAt ='));
  const note = entry(7, 'dinner', 'Leftovers');
  const writes: number[] = [];
  const alerts: string[] = [];
  let fail = true;
  let meals = [entry(6, 'lunch'), note];
  const remove: () => Promise<void> = vm.runInNewContext(ts.transpileModule(source + '\nremoveFromPlan;', {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    target: { entry: note }, deleting: { current: false }, pending: { current: null },
    formatCivilDate: () => note.date, t: (key: string) => key,
    api: { deleteMealPlan: async (id: number) => { writes.push(id); if (fail) throw new Error('offline'); } },
    AppAlert: { alert: (title: string) => alerts.push(title) },
    setRemoving() {}, setTarget() {}, portions: {}, entryPortions: () => 1,
    setEntries: (update: (list: MealPlanEntry[]) => MealPlanEntry[]) => { meals = update(meals); },
  });
  const first = remove();
  assert.deepEqual(writes, [7]);
  assert.deepEqual(alerts, []);
  await Promise.all([first, remove()]);
  assert.deepEqual(writes, [7]);
  assert.equal(meals.length, 2);
  assert.deepEqual(alerts, ['common.error']);
  fail = false;
  await remove();
  assert.deepEqual(writes, [7, 7]);
  assert.deepEqual(meals.map(meal => meal.id), [6]);
  assert.deepEqual(alerts, ['common.error']);
});
