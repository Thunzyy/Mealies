import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as planning from '../src/lib/randomWeekPlan';
import * as calendar from '../src/lib/mealPlanCalendar';
import * as civil from '../src/lib/civilDate';
import * as eligibility from '../src/lib/mealRecipeEligibility';
import * as presentation from '../src/lib/mealPlanPresentation';
import * as goalsModel from '../src/lib/nutritionGoals';
import * as portionsModel from '../src/lib/planPortions';
import * as planningNutrition from '../src/lib/planningNutrition';
import * as recipeNutrition from '../src/lib/recipeNutrition';
import { createNutritionIndex } from '../src/lib/recipeNutritionFilter';
import type { CreateMealPlanEntry, MealPlanEntry, RecipeNutrition, RecipeSummary } from '../src/types';

type Child = Element | string | number | boolean | null | undefined | Child[];
interface Element { type: string; props: {
  children?: Child; confirm?: Element['props']; title?: string; label?: string; accessibilityLabel?: string; accessibilityRole?: string;
  disabled?: boolean; onPress?: () => void | Promise<void>; onBack?: () => void;
  value?: string; minDate?: string; onChange?: (date: string) => void; onClose?: () => void;
  compact?: boolean; recipe?: RecipeSummary; caption?: string; selected?: boolean;
  goals?: goalsModel.NutritionGoals; states?: Array<{ status: string; nutrition?: RecipeNutrition }>;
} }
interface Effect { deps: readonly unknown[]; cleanup?: () => void }
interface DialogModule { default?: (props: { weekStart: string; entries: MealPlanEntry[]; onClose: () => void; onSaved: () => void }) => Element }
const source = ts.transpileModule(readFileSync('src/components/RandomWeekDialog.tsx', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const drain = () => new Promise<void>(resolve => setImmediate(resolve));
const recipe: RecipeSummary = { id: 'synthetic', slug: 'synthetic', name: 'Synthetic', userId: 'test', groupId: 'test', tags: [],
  recipeCategory: ['breakfast', 'lunch', 'dinner'].map(name => ({ name, slug: name })) };
const sameDeps = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((item, index) => Object.is(item, b[index]));

function harness(weekStart = '2026-10-19', initialTime = '2026-10-20T12:00:00', entries: MealPlanEntry[] = [], availableRecipes = [recipe], recipeRead?: () => Promise<RecipeSummary[]>, planRead?: (start: string, end: string) => Promise<MealPlanEntry[]>,
  goals: goalsModel.NutritionGoals = goalsModel.DEFAULT_NUTRITION_GOALS, nutrition = new Map<string, RecipeNutrition>()) {
  const nutritionReads: string[] = [];
  const index = createNutritionIndex(async slug => {
    nutritionReads.push(slug);
    const found = availableRecipes.find(item => item.slug === slug);
    return { id: found?.id ?? slug, nutrition: found ? nutrition.get(found.id) : undefined };
  });
  let now = new Date(initialTime);
  class ClockDate extends Date {
    constructor(value?: string | number | Date, month?: number, day?: number) {
      super(month !== undefined ? new Date(Number(value), month, day ?? 1).getTime()
        : value === undefined ? now.getTime() : value instanceof Date ? value.getTime() : value);
    }
  }
  const state: unknown[] = [];
  const pendingEffects: Array<() => void> = [];
  const effects = new Set<Effect>();
  const timers = new Map<number, () => void>();
  let timerId = 0, cursor = 0, reads = 0, dirty = false;
  const writes: CreateMealPlanEntry[] = [];
  const ranges: Array<[string, string]> = [];
  const t = (key: string, values?: { count?: number }) => values?.count === undefined ? key : `${key}:${values.count}`;
  let latest = entries;
  let foreground: ((state: string) => void) | undefined;
  let tree: Element;
  // SAFETY: stable hook order initializes each typed slot before it is read.
  const slot = <T>(index: number) => state[index] as T;
  const react = {
    useState<T extends string | number | boolean | null | unknown[]>(initial: T | (() => T)) {
      const index = cursor++;
      // eslint-disable-next-line anti-slop/no-runtime-typeof -- React accepts lazy state initializers.
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [slot<T>(index), (next: T | ((previous: T) => T)) => {
        // eslint-disable-next-line anti-slop/no-runtime-typeof -- React accepts state updater functions.
        const value = typeof next === 'function' ? next(slot<T>(index)) : next;
        if (!Object.is(value, state[index])) { state[index] = value; dirty = true; }
      }];
    },
    useRef<T>(initial: T) {
      const index = cursor++;
      if (!(index in state)) state[index] = { current: initial };
      return slot<{ current: T }>(index);
    },
    useEffect(callback: () => void | (() => void), deps: readonly unknown[]) {
      const index = cursor++;
      const previous = slot<Effect | undefined>(index);
      if (previous && sameDeps(previous.deps, deps)) return;
      const effect: Effect = { deps };
      state[index] = effect; effects.add(effect);
      pendingEffects.push(() => { previous?.cleanup?.(); const cleanup = callback(); if (cleanup) effect.cleanup = cleanup; });
    },
  };
  const jsx = (type: string, props: Element['props']) => ({ type, props });
  const dependencies = new Map<string, unknown>(Object.entries({
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    './DelayedSpinner': { __esModule: true, default: 'DelayedSpinner' },
    'react-native': { ActivityIndicator: 'ActivityIndicator', Text: 'Text', View: 'View', TouchableOpacity: 'TouchableOpacity', Keyboard: { dismiss: () => {} },
      StyleSheet: { create: () => ({}) }, AppState: { addEventListener: (_event: string, callback: (value: string) => void) => {
        foreground = callback; return { remove: () => { foreground = undefined; } };
      } } },
    'react-i18next': { useTranslation: () => ({ t, i18n: { language: 'fr' } }) },
    '../context/AuthContext': { useAuth: () => ({ serverUrl: '', token: '' }) },
    '../theme': { useTheme: () => ({ colors: {} }), useThemedStyles: () => ({}) },
    '../hooks/useNutritionGoals': { useNutritionGoals: () => ({ goals, loaded: true, save: async () => true }) },
    '../hooks/usePlanPortions': { usePlanPortions: () => ({ portions: {}, setPortions: async () => true }) },
    '../lib/planPortions': portionsModel,
    '../lib/nutritionGoals': goalsModel, '../lib/planningNutrition': planningNutrition, '../lib/recipeNutrition': recipeNutrition,
    '../lib/recipeNutritionIndex': { recipeNutritionIndex: index },
    '../lib/randomWeekPlan': { ...planning,
      saveRandomWeek: ((proposals, existing, create, onSaved, isActive) =>
        planning.saveRandomWeek(proposals, existing, create, onSaved, isActive, () => now)) satisfies typeof planning.saveRandomWeek,
    }, '../lib/mealPlanCalendar': calendar, '../lib/civilDate': civil,
    '../lib/mealRecipeEligibility': eligibility, '../lib/mealPlanPresentation': presentation,
    '../lib/mealieApi': { api: {
      getMealPlans: async (start: string, end: string) => { reads++; ranges.push([start, end]); return { items: planRead ? await planRead(start, end) : latest }; },
      getRecipes: async () => { reads++; return { items: recipeRead ? await recipeRead() : availableRecipes, total_pages: 1 }; },
      createMealPlan: async (payload: CreateMealPlanEntry) => { writes.push(payload); },
    } },
    './PlanningNutrition': { PlanningDayNutritionTotal: 'PlanningDayNutritionTotal' },
    './norish/Card': { Card: 'Card' },
    './norish/ToggleChip': { ToggleChip: 'ToggleChip' },
    ...Object.fromEntries(['AppSheet', 'ActionButton', 'AppCard', 'SearchField', 'WeekRecipeRow', 'RandomPlanDatePicker', 'MealLabel'].map(name => [`./${name}`, { __esModule: true, default: name }])),
  }));
  const exports: DialogModule = {};
  vm.runInNewContext(source, { exports, Date: ClockDate, Error,
    setTimeout: (callback: () => void) => { timers.set(++timerId, callback); return timerId; },
    clearTimeout: (id: number) => timers.delete(id),
    require: (id: string) => { assert.ok(dependencies.has(id), `Unexpected import: ${id}`); return dependencies.get(id); },
  });
  const nodes = (child: Child): Element[] => {
    if (Array.isArray(child)) return child.flatMap(nodes);
    // eslint-disable-next-line anti-slop/no-runtime-typeof -- JSX children also contain primitive values.
    return child && typeof child === 'object' ? [child, ...nodes(child.props.children), ...(child.props.confirm ? [{ type: 'Confirm', props: child.props.confirm }] : [])] : [];
  };
  const render = () => {
    let passes = 0;
    do {
      assert.ok(passes++ < 10, 'Dialog effects settle');
      dirty = false; cursor = 0;
      tree = exports.default!({ weekStart, entries, onClose: () => {}, onSaved: () => {} });
      while (pendingEffects.length) pendingEffects.shift()!();
    } while (dirty);
  };
  render();
  return {
    nutritionReads,
    texts: () => nodes(tree).filter(item => item.type === 'Text').map(item => item.props.children),
    get reads() { return reads; },
    get title() { return tree.props.title; },
    writes, ranges,
    async chooseDate(date: string) { assert.equal(tree.type, 'AppSheet'); nodes(tree).find(n => n.type === 'RandomPlanDatePicker')!.props.onChange?.(date); await drain(); render(); },
    async cancelDate() { assert.equal(tree.type, 'AppSheet'); tree.props.onBack!(); await drain(); render(); },
    setLatest(value: MealPlanEntry[]) { latest = value; },
    actions: (label: string) => nodes(tree).filter(item => item.props.label === label),
    get rows() { return nodes(tree).filter(item => item.type === 'WeekRecipeRow'); },
    get dayTotals() { return nodes(tree).filter(item => item.type === 'PlanningDayNutritionTotal'); },
    get headings() { return nodes(tree).filter(item => item.props.accessibilityRole === 'header').map(item => item.props.children); },
    hasText: (text: string) => nodes(tree).some(item => item.type === 'Text' && item.props.children === text),
    action: (label: string) => { const item = nodes(tree).find(item => item.props.label === label || item.props.accessibilityLabel === label); assert.ok(item, `Missing action: ${label}`); return item; },
    async press(label: string) { const item = this.action(label); assert.ok(!item.props.disabled); await item.props.onPress?.(); await drain(); render(); },
    async back() { assert.ok(tree.props.onBack, 'The chooser goes back from its header'); tree.props.onBack(); await drain(); render(); },
    async settle() { await drain(); render(); },
    advance(date: string, resume = false) { now = new Date(date); if (resume) foreground?.('active'); else [...timers.values()][0]?.(); render(); },
    unmount() { effects.forEach(effect => effect.cleanup?.()); assert.equal(timers.size, 0); assert.equal(foreground, undefined); },
  };
}

test('Tuesday hides Monday and excludes it from selection, draw and redraw', async () => {
  const h = harness();
  assert.ok(h.hasText('mealPlan.weekScopeCount:18'));
  await h.press('mealPlan.weekScopeCustom');
  assert.equal(h.headings.length, 6);
  assert.equal(h.actions('mealPlan.mealTypes.breakfast').length, 6);
  assert.ok(h.actions('mealPlan.addSnack').every(item => !item.props.accessibilityLabel?.includes('lundi')));
  await h.press('mealPlan.mealTypes.breakfast');
  assert.ok(h.hasText('mealPlan.weekScopeCount:17'));
  await h.press('mealPlan.weekRandomDraw');
  assert.equal(h.rows.length, 17);
  assert.ok(h.hasText('mealPlan.weekScopeCount:17'));
  assert.equal(h.headings.length, 6);
  await h.press('mealPlan.randomAgain');
  assert.equal(h.rows.length, 17);
  assert.equal(h.headings.length, 6);
  h.unmount();
});

test('a fully past week disables draw and its handler performs no reads', async () => {
  const h = harness('2026-10-12');
  assert.ok(h.hasText('mealPlan.weekScopeCount:0'));
  const draw = h.action('mealPlan.weekRandomDraw');
  assert.equal(draw.props.disabled, true);
  await draw.props.onPress?.();
  assert.equal(h.reads, 0);
  await h.press('mealPlan.weekScopeCustom');
  assert.equal(h.headings.length, 0);
  assert.equal(h.actions('mealPlan.addSnack').length, 0);
  assert.equal(h.actions('mealPlan.mealTypes.breakfast').length, 0);
  h.unmount();
});

for (const resume of [false, true]) {
  test(`midnight ${resume ? 'foreground return' : 'timer'} updates picker and an open preview consistently`, async () => {
    const h = harness('2026-10-19', '2026-10-19T23:59:59');
    await h.press('mealPlan.weekRandomDraw');
    assert.equal(h.rows.length, 21);
    h.advance('2026-10-20T00:00:01', resume);
    assert.equal(h.rows.length, 18);
    assert.ok(h.hasText('mealPlan.weekScopeCount:18'));
    assert.equal(h.action('mealPlan.weekRandomConfirm:18').props.disabled, false);
    await h.press('mealPlan.weekScopeEdit');
    await h.press('mealPlan.weekScopeCustom');
    assert.equal(h.headings.length, 6);
    assert.equal(h.actions('mealPlan.mealTypes.breakfast').length, 6);
    assert.ok(h.hasText('mealPlan.weekScopeCount:18'));
    h.unmount();
  });
}

const plannedEntry = (id: number, date: string, entryType: MealPlanEntry['entryType'], withRecipe = true): MealPlanEntry => ({
  id, date, entryType, groupId: 'test', householdId: 'test', userId: 'test',
  ...(withRecipe ? { recipe: { ...recipe, id: `existing-${id}`, name: `Existing ${id}` } } : { title: 'Existing note', text: 'Keep this text' }),
});

test('opening shows only upcoming days compactly with notes, snacks and legacy courses, without reads or writes', () => {
  const entries = [plannedEntry(1, '2026-10-19', 'breakfast'), plannedEntry(2, '2026-10-20', 'lunch'),
    plannedEntry(3, '2026-10-20', 'dinner', false), plannedEntry(4, '2026-10-20', 'snack'), plannedEntry(5, '2026-10-21', 'side')];
  const before = structuredClone(entries);
  const h = harness(undefined, undefined, entries);
  assert.equal(h.reads, 0);
  assert.equal(h.writes.length, 0);
  assert.equal(h.rows.length, 3);
  assert.ok(h.rows.every(row => row.props.compact && row.props.caption?.includes('mealPlan.weekPlanned') && !row.props.children));
  assert.ok(h.hasText('Existing note'));
  assert.ok(h.hasText('Keep this text'));
  assert.ok(h.hasText('mealPlan.weekScopeCount:16'));
  assert.deepEqual(entries, before);
  h.unmount();
});

test('one snack per day skips planned and requested snacks and waits for confirmation', async () => {
  const h = harness(undefined, undefined, [plannedEntry(1, '2026-10-21', 'snack')]);
  await h.press('mealPlan.addSnack');
  await h.press('mealPlan.fillSnacks');
  assert.ok(h.hasText('mealPlan.weekScopeCount:23'));
  await h.press('mealPlan.weekRandomDraw');
  assert.equal(h.rows.filter(row => row.props.caption === 'mealPlan.mealTypes.snack').length, 5);
  assert.equal(h.writes.length, 0);
  await h.press('mealPlan.weekRandomConfirm:23');
  const snacks = h.writes.filter(item => item.entryType === 'snack');
  assert.equal(new Set(snacks.map(item => item.date)).size, 5);
  assert.ok(snacks.every(item => item.date !== '2026-10-21'));
  h.unmount();
});

test('two requested snacks coexist with an existing snack and save only after confirmation', async () => {
  const entries = [plannedEntry(1, '2026-10-20', 'snack')];
  const before = structuredClone(entries);
  const h = harness(undefined, undefined, entries);
  await h.press('mealPlan.addSnack');
  await h.press('mealPlan.addSnack');
  assert.ok(h.hasText('mealPlan.weekScopeCount:20'));
  assert.equal(h.reads, 0);
  await h.press('mealPlan.weekRandomDraw');
  assert.equal(h.rows.length, 21);
  assert.equal(h.rows.filter(row => row.props.caption === 'mealPlan.mealTypes.snack').length, 2);
  assert.equal(h.writes.length, 0);
  await h.press('mealPlan.weekRandomConfirm:20');
  assert.equal(h.writes.length, 20);
  assert.equal(h.writes.filter(item => item.entryType === 'snack' && item.date === '2026-10-20').length, 2);
  assert.ok(h.writes.every(item => item.date >= '2026-10-20'));
  assert.deepEqual(entries, before);
  h.unmount();
});

test('removing one pending snack and cancelling the dialog never writes', async () => {
  const h = harness();
  await h.press('mealPlan.addSnack');
  await h.press('mealPlan.addSnack');
  await h.press('mealPlan.weekRemoveMeal');
  assert.ok(h.hasText('mealPlan.weekScopeCount:19'));
  await h.press('mealPlan.weekRandomDraw');
  assert.equal(h.rows.filter(row => row.props.caption === 'mealPlan.mealTypes.snack').length, 1);
  h.unmount();
  assert.equal(h.writes.length, 0);
});

test('drawing refreshes existing entries and never proposes an occupied main meal', async () => {
  const h = harness();
  h.setLatest([plannedEntry(1, '2026-10-20', 'lunch')]);
  await h.press('mealPlan.weekRandomDraw');
  assert.ok(h.hasText('mealPlan.weekScopeCount:17'));
  assert.equal(h.rows.filter(row => row.props.caption?.includes('mealPlan.weekPlanned')).length, 1);
  assert.equal(h.rows.length, 18);
  await h.press('mealPlan.weekRandomConfirm:17');
  assert.ok(!h.writes.some(item => item.date === '2026-10-20' && item.entryType === 'lunch'));
  h.unmount();
});

test('a full week still permits requested snacks and explains why no main meals need generating', async () => {
  const entries = calendar.weekCalendarDays(new Date('2026-10-19T12:00:00')).flatMap((day, index) =>
    presentation.MAIN_MEAL_TYPES.map((type, meal) => plannedEntry(index * 3 + meal, civil.formatCivilDate(day), type)));
  const h = harness(undefined, undefined, entries);
  assert.ok(h.hasText('mealPlan.weekRandomFull'));
  assert.equal(h.action('mealPlan.weekRandomDraw').props.disabled, true);
  await h.press('mealPlan.addSnack');
  assert.ok(h.hasText('mealPlan.weekScopeCount:1'));
  assert.equal(h.action('mealPlan.weekRandomDraw').props.disabled, false);
  await h.press('mealPlan.weekRandomDraw');
  assert.equal(h.rows.length, 19);
  assert.equal(h.rows.filter(row => row.props.caption === 'mealPlan.mealTypes.snack').length, 1);
  h.unmount();
  assert.equal(h.writes.length, 0);
});

test('replacement is selected by the whole accessible recipe card, without a nested Choose button or server write', async () => {
  const alternative = { ...recipe, id: 'alternative', name: 'Alternative' };
  const h = harness(undefined, undefined, [], [recipe, alternative]);
  await h.press('mealPlan.weekRandomDraw');
  const original = h.rows.map(row => row.props.recipe?.id);
  await h.press('mealPlan.weekReplaceMeal');
  assert.equal(h.actions('mealPlan.weekChooseRecipe').length, 0);
  const selectedId = h.rows[0].props.recipe?.id;
  const card = h.action('mealPlan.weekChooseNamed');
  assert.equal(card.type, 'TouchableOpacity');
  assert.equal(card.props.accessibilityRole, 'button');
  await h.press('mealPlan.weekChooseNamed');
  assert.equal(h.rows[0].props.recipe?.id, selectedId);
  assert.notEqual(selectedId, original[0]);
  assert.deepEqual(h.rows.slice(1).map(row => row.props.recipe?.id), original.slice(1));
  assert.equal(h.writes.length, 0);
  h.unmount();
});

test('a plus chooses a recipe before generation, preserves it across scope changes and redraw, and writes only on confirmation', async () => {
  const alternative = { ...recipe, id: 'alternative', name: 'Alternative' };
  const h = harness(undefined, undefined, [], [recipe, alternative]);
  assert.equal(h.reads, 0);
  assert.equal(h.actions('mealPlan.addToMeal').length, 18);
  assert.ok(!h.hasText('mealPlan.weekPending'));
  await h.press('mealPlan.addToMeal');
  assert.equal(h.title, 'mealPlan.modeRecipe');
  assert.equal(h.reads, 1, 'Opening the chooser only reads the recipe library');
  const selected = h.rows[0].props.recipe?.id;
  await h.press('mealPlan.weekChooseNamed');
  assert.equal(h.rows.length, 1);
  assert.equal(h.actions('mealPlan.addToMeal').length, 17);
  assert.ok(h.action('mealPlan.weekRandomConfirm:1'));
  await h.press('mealPlan.weekScopeCustom');
  assert.equal(h.rows[0].props.recipe?.id, selected);
  await h.press('mealPlan.weekRandomDraw');
  assert.equal(h.rows.length, 18);
  assert.equal(h.rows[0].props.recipe?.id, selected);
  await h.press('mealPlan.randomAgain');
  assert.equal(h.rows[0].props.recipe?.id, selected);
  assert.equal(h.writes.length, 0);
  await h.press('mealPlan.weekRandomConfirm:18');
  assert.equal(h.writes.find(item => item.date === '2026-10-20' && item.entryType === 'breakfast')?.recipeId, selected);
  assert.equal(h.writes.length, 18);
  h.unmount();
});

test('manual choices can be confirmed without generating any other meals', async () => {
  const h = harness();
  await h.press('mealPlan.addToMeal');
  await h.press('mealPlan.weekChooseNamed');
  await h.press('mealPlan.weekRandomConfirm:1');
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].date, '2026-10-20');
  assert.equal(h.writes[0].entryType, 'breakfast');
  h.unmount();
});

test('snacks remain addable after generation and their plus lets the user choose a recipe', async () => {
  const h = harness();
  await h.press('mealPlan.weekRandomDraw');
  assert.equal(h.actions('mealPlan.addSnack').length, 6);
  await h.press('mealPlan.addSnack');
  assert.equal(h.rows.length, 18);
  assert.equal(h.actions('mealPlan.addToMeal').length, 1);
  await h.press('mealPlan.addToMeal');
  assert.equal(h.title, 'mealPlan.modeRecipe');
  await h.press('mealPlan.weekChooseNamed');
  assert.equal(h.rows.length, 19);
  assert.equal(h.rows.filter(row => row.props.caption === 'mealPlan.mealTypes.snack').length, 1);
  await h.press('mealPlan.addSnack');
  await h.press('mealPlan.addToMeal');
  await h.press('mealPlan.weekChooseNamed');
  assert.equal(h.rows.filter(row => row.props.caption === 'mealPlan.mealTypes.snack').length, 2);
  assert.equal(h.actions('mealPlan.addSnack').length, 6);
  assert.equal(h.writes.length, 0);
  h.unmount();
});

test('removing a manually chosen meal brings back its plus and no server write occurs', async () => {
  const h = harness();
  await h.press('mealPlan.addToMeal');
  await h.press('mealPlan.weekChooseNamed');
  await h.press('mealPlan.weekRemoveMeal');
  assert.equal(h.rows.length, 0);
  assert.equal(h.actions('mealPlan.addToMeal').length, 18);
  assert.equal(h.writes.length, 0);
  h.unmount();
});

test('a cancelled or expired manual chooser cannot add a meal when its library request finishes', async () => {
  let release!: (recipes: RecipeSummary[]) => void;
  const h = harness('2026-10-19', '2026-10-19T23:59:59', [], [], () => new Promise(resolve => { release = resolve; }));
  await h.press('mealPlan.addToMeal');
  await h.back();
  release([recipe]); await h.settle();
  assert.equal(h.title, 'mealPlan.weekRandomTitle');
  assert.equal(h.rows.length, 0);
  await h.press('mealPlan.addToMeal');
  release([recipe]); await h.settle();
  const staleChoice = h.action('mealPlan.weekChooseNamed');
  h.advance('2026-10-20T00:00:01');
  await staleChoice.props.onPress?.(); await h.settle();
  assert.equal(h.rows.length, 0);
  assert.equal(h.actions('mealPlan.addToMeal').length, 18);
  assert.equal(h.writes.length, 0);
  h.unmount();
});

test('manual recipe loading errors offer a retry and preserve meal eligibility', async () => {
  let attempts = 0;
  const dinnerOnly = { ...recipe, id: 'dinner-only', recipeCategory: [{ name: 'dinner', slug: 'dinner' }] };
  const h = harness(undefined, undefined, [], [], async () => {
    if (++attempts === 1) throw new Error('Synthetic recipe read failed');
    return [dinnerOnly, recipe];
  });
  await h.press('mealPlan.addToMeal');
  assert.ok(h.hasText('Synthetic recipe read failed'));
  await h.press('common.retry');
  assert.equal(h.rows.length, 1);
  assert.equal(h.rows[0].props.recipe?.id, recipe.id);
  await h.press('mealPlan.weekChooseNamed');
  assert.equal(h.rows.length, 1);
  assert.equal(h.writes.length, 0);
  h.unmount();
});

test('short presets and an inclusive custom date constrain preview, reads and confirmation', async () => {
  const h = harness();
  await h.press('mealPlan.rangeDays:3');
  assert.equal(h.headings.length, 3);
  await h.press('mealPlan.rangeChooseEnd');
  await h.chooseDate('2026-10-21');
  assert.equal(h.headings.length, 2);
  await h.press('mealPlan.weekRandomDraw');
  assert.equal(h.rows.length, 6);
  assert.deepEqual(h.ranges.at(-1), ['2026-10-20', '2026-10-21']);
  await h.press('mealPlan.weekRandomConfirm:6');
  assert.equal(h.writes.length, 6);
  assert.ok(h.writes.every(item => item.date >= '2026-10-20' && item.date <= '2026-10-21'));
  h.unmount();
});

test('extending beyond Sunday loads existing meals before enabling generation', async () => {
  let resolve!: (entries: MealPlanEntry[]) => void;
  const h = harness(undefined, undefined, [], [recipe], undefined,
    () => new Promise<MealPlanEntry[]>(done => { resolve = done; }));
  await h.press('mealPlan.rangeDays:7');
  assert.equal(h.action('mealPlan.weekRandomDraw').props.disabled, true);
  assert.equal(h.headings.length, 0, 'Do not present unverified days as empty');
  await h.action('mealPlan.weekRandomDraw').props.onPress?.();
  assert.equal(h.reads, 1);
  assert.deepEqual(h.ranges[0], ['2026-10-20', '2026-10-26']);
  resolve([plannedEntry(100, '2026-10-26', 'lunch')]); await h.settle();
  assert.equal(h.headings.length, 7);
  assert.equal(h.rows[0].props.recipe?.id, 'existing-100');
  assert.ok(h.hasText('mealPlan.weekScopeCount:20'));
  assert.equal(h.action('mealPlan.weekRandomDraw').props.disabled, false);
  h.unmount();
});

test('cancelled date selection and late range responses cannot change the chosen period', async () => {
  let resolve!: (entries: MealPlanEntry[]) => void;
  const h = harness(undefined, undefined, [], [recipe], undefined,
    () => new Promise<MealPlanEntry[]>(done => { resolve = done; }));
  await h.press('mealPlan.rangeChooseEnd'); await h.cancelDate();
  assert.equal(h.reads, 0); assert.equal(h.headings.length, 6);
  await h.press('mealPlan.rangeDays:7');
  await h.press('mealPlan.rangeWeekEnd');
  resolve([plannedEntry(100, '2026-10-20', 'breakfast')]); await h.settle();
  assert.equal(h.headings.length, 6); assert.equal(h.rows.length, 0);
  assert.ok(h.hasText('mealPlan.weekScopeCount:18'));
  h.unmount();
});

test('failed extended-range loading stays blocked and supports retry without writing', async () => {
  let attempts = 0;
  const h = harness(undefined, undefined, [], [recipe], undefined, async () => {
    if (!attempts++) throw new Error('Range unavailable');
    return [plannedEntry(100, '2026-10-26', 'dinner')];
  });
  await h.press('mealPlan.rangeDays:7'); await h.settle();
  assert.ok(h.hasText('Range unavailable'));
  assert.equal(h.action('mealPlan.weekRandomDraw').props.disabled, true);
  await h.press('common.retry'); await h.settle();
  assert.equal(h.rows.length, 1);
  assert.equal(h.action('mealPlan.weekRandomDraw').props.disabled, false);
  assert.equal(h.writes.length, 0);
  h.unmount();
});

test('manual meals and snack slots survive shrinking and expanding the selected range', async () => {
  const h = harness();
  await h.press('mealPlan.addSnack');
  await h.press('mealPlan.addToMeal'); await h.press('mealPlan.weekChooseNamed');
  await h.press('mealPlan.rangeDays:3');
  assert.equal(h.rows.length, 1);
  assert.ok(h.hasText('mealPlan.weekScopeCount:10'));
  await h.press('mealPlan.rangeDays:7'); await h.settle();
  assert.equal(h.rows.length, 1);
  assert.ok(h.hasText('mealPlan.weekScopeCount:22'));
  await h.press('mealPlan.weekRandomDraw');
  assert.equal(h.rows.length, 22);
  assert.equal(h.writes.length, 0);
  h.unmount();
});

test('a stale date choice after midnight is rejected and no past day reappears', async () => {
  const h = harness('2026-10-19', '2026-10-20T23:59:59');
  await h.press('mealPlan.rangeChooseEnd');
  h.advance('2026-10-21T00:00:01');
  await h.chooseDate('2026-10-20');
  await h.cancelDate();
  assert.equal(h.headings.length, 5);
  assert.equal(h.reads, 0); assert.equal(h.writes.length, 0);
  h.unmount();
});

test('with goals, balancing reads nutrition, draws only recipes declaring the goal values and compares each day', async () => {
  const known = { ...recipe, id: 'known', slug: 'known', name: 'Known' };
  const unknown = { ...recipe, id: 'unknown', slug: 'unknown', name: 'Unknown' };
  const goals = { ...goalsModel.DEFAULT_NUTRITION_GOALS, objective: 'maintain' as const, targets: { calories: 1500 } };
  const h = harness('2026-10-19', '2026-10-25T08:00:00', [], [known, unknown], undefined, undefined, goals,
    new Map([['known', { calories: '500 kcal' }]]));
  // Balancing is offered and on by default, as saved in Settings.
  assert.equal(h.action('mealPlan.balanceGoals').props.selected, true);
  await h.press('mealPlan.weekRandomDraw');
  assert.deepEqual([...h.nutritionReads].sort(), ['known', 'unknown']);
  assert.ok(h.rows.length > 0);
  assert.ok(h.rows.every(row => row.props.recipe?.id === 'known'), 'a recipe without the goal value is not drawn');
  // Each day is drawn like the planning day (gauge and rings), from the values already read.
  const totals = h.dayTotals;
  assert.ok(totals.length > 0, 'the day is compared with the goal');
  assert.ok(totals.every(total => total.props.goals === goals));
  assert.ok(totals.some(total => total.props.states?.some(state => state.status === 'ready' && state.nutrition?.calories === '500 kcal')));
  h.unmount();
});

test('without goals the dialog offers no balancing and reads no nutrition', async () => {
  const h = harness('2026-10-19', '2026-10-25T08:00:00');
  assert.equal(h.actions('mealPlan.balanceGoals').length, 0);
  await h.press('mealPlan.weekRandomDraw');
  assert.equal(h.nutritionReads.length, 0);
  assert.equal(h.dayTotals.length, 0);
  h.unmount();
});
