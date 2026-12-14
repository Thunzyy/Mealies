import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { planningDayMealsRenderer } from './helpers/planningDayMeals';
import ts from 'typescript';
import { formatCivilDate } from '../src/lib/civilDate';
import type { CreateMealPlanEntry, MealPlanEntry, RecipeSummary } from '../src/types';
import * as eligibility from '../src/lib/mealRecipeEligibility';
import * as mealPresentation from '../src/lib/mealPlanPresentation';
import * as planningNutrition from '../src/lib/planningNutrition';
const { MAIN_MEAL_TYPES, MEAL_DESTINATIONS } = mealPresentation;

interface Element {
  type: string;
  props: {
    children?: Element | Element[];
    actions?: Element;
    confirm?: { label: string; disabled?: boolean; loading?: boolean; accessibilityLabel?: string; onPress?: () => void | Promise<void> };
    serverUrl?: string;
    token?: string;
    recipe?: RecipeSummary;
    disabled?: boolean;
    label?: string;
    accessibilityLabel?: string;
    accessibilityRole?: string;
    alert?: boolean;
    accessibilityState?: { checked?: boolean; selected?: boolean };
    onPress?: () => void;
    onClose?: () => void;
    busy?: boolean;
    ref?: { current: { scrollTo: (position: { x: number; animated: boolean }) => void } | null };
    onLayout?: (event: { nativeEvent: { layout: { x: number; y: number; width: number; height: number } } }) => void;
    onContentSizeChange?: (width: number, height: number) => void;
  };
}
interface Props { visible: boolean; onClose: () => void; recipe: Pick<RecipeSummary, 'id' | 'name' | 'image' | 'recipeCategory'> }
interface EffectSlot { deps: readonly unknown[]; cleanup?: () => void }
interface TestModule {
  default: (props: Props) => Element;
  calendar: { calendarDay: (date: Date) => Date; moveDays: (date: Date, amount: number) => Date; monday: (date: Date) => Date };
}
const source = ts.transpileModule(readFileSync('src/components/RecipePlanDialog.tsx', 'utf8')
  + '\nexport const calendar = { calendarDay, moveDays, monday };', {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const sameDeps = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((item, index) => Object.is(item, b[index]));
const drain = () => new Promise<void>(resolve => setImmediate(resolve));
const today = new Date(2026, 9, 19, 9, 30);

async function harness(now = today, readWeek: (start: string, end: string) => Promise<{ items: MealPlanEntry[] }> = async () => ({ items: [] })) {
  let clock = now;
  class FixedDate extends Date {
    constructor(value?: string | number | Date) { super(value === undefined ? clock.getTime() : value instanceof Date ? value.getTime() : value); }
  }
  const slots: unknown[] = [];
  const effects = new Set<EffectSlot>();
  const pendingEffects: Array<() => void> = [];
  const requests: Array<{ data: CreateMealPlanEntry; resolve: () => void; reject: (error: Error) => void }> = [];
  const replacements: Array<{ expected: MealPlanEntry; recipeId: string }> = [];
  const notices: string[][] = [];
  const announcements: string[] = [];
  const timers = new Set<() => void>();
  let cursor = 0;
  let dirty = false;
  let unmounted = false;
  let updatesAfterUnmount = 0;
  let closes = 0;
  let tree: Element;
  let props: Props = { visible: true, recipe: { id: 'synthetic-recipe', name: 'Synthetic recipe', recipeCategory: ['breakfast', 'lunch', 'dinner'].map(name => ({ name, slug: name })) }, onClose: () => { closes++; } };
  // SAFETY: each hook position has a stable type and is initialized before reading.
  const slot = <T>(index: number): T => slots[index] as T;
  const react = {
    useState<T extends Date | string | boolean | null>(initial: T | (() => T)) {
      const index = cursor++;
      // React's public lazy initializer/updater contract accepts functions.
      // eslint-disable-next-line anti-slop/no-runtime-typeof
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      return [slot<T>(index), (next: T | ((previous: T) => T)) => {
        if (unmounted) updatesAfterUnmount++;
        // eslint-disable-next-line anti-slop/no-runtime-typeof
        const value = typeof next === 'function' ? next(slot<T>(index)) : next;
        if (!Object.is(value, slots[index])) { slots[index] = value; dirty = true; }
      }] as const;
    },
    useRef<T>(initial: T) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slot<{ current: T }>(index);
    },
    useMemo<T>(factory: () => T, deps: readonly unknown[]) {
      const index = cursor++;
      const previous = slot<{ deps: readonly unknown[]; value: T } | undefined>(index);
      if (!previous || !sameDeps(previous.deps, deps)) slots[index] = { deps, value: factory() };
      return slot<{ value: T }>(index).value;
    },
    useLayoutEffect(effect: () => void | (() => void), deps: readonly unknown[]) {
      const index = cursor++;
      const previous = slot<EffectSlot | undefined>(index);
      if (previous && sameDeps(previous.deps, deps)) return;
      const state: EffectSlot = { deps };
      slots[index] = state;
      effects.add(state);
      pendingEffects.push(() => {
        previous?.cleanup?.();
        if (previous) effects.delete(previous);
        const cleanup = effect();
        if (cleanup) state.cleanup = cleanup;
      });
    },
  };
  const jsx = (type: string, props: Element['props']): Element => type === 'PlanningDayMeals' ? renderMeals(props) : { type, props };
  const dependencies = new Map<string, unknown>(Object.entries({
    react: { ...react, useEffect: react.useLayoutEffect },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { ScrollView: 'ScrollView', Text: 'Text', View: 'View', TouchableOpacity: 'TouchableOpacity', StyleSheet: { create: () => ({}) },
      AccessibilityInfo: { announceForAccessibility: (label: string) => announcements.push(label) } },
    'react-native-reanimated': { __esModule: true, default: { View: 'AnimatedView' }, ReduceMotion: { System: 'system' },
      Keyframe: class { duration() { return this; } reduceMotion() { return this; } } },
    'react-i18next': { useTranslation: () => ({ t: (key: string, options?: { name?: string }) =>
      key === 'recipePlan.insteadOf' ? `À la place de « ${options?.name} »` : key, i18n: { resolvedLanguage: 'fr' } }) },
    './ActionButton': { default: 'ActionButton' }, './AppIcon': { default: 'AppIcon' }, './MealLabel': { default: 'MealLabel' }, './AppSheet': { default: 'AppSheet' },
    './PlanningDayCard': { default: 'PlanningDayCard' }, './PlanningRecipeThumbnail': { __esModule: true, default: 'PlanningRecipeThumbnail' },
    './PlanningDayMeals': { __esModule: true, default: 'PlanningDayMeals' },
    './norish/IconButton': { IconButton: 'IconButton' }, './norish/PressableScale': { PressableScale: 'PressableScale' },
    './norish/SectionLabel': { SectionLabel: 'SectionLabel' }, './norish/SheetNote': { SheetNote: 'SheetNote' },
    '../components/PlanningNutrition': { PlanningDayNutritionTotal: 'PlanningDayNutritionTotal', PlanningEntryNutrition: 'PlanningEntryNutrition',
      usePlanningNutritionText: () => ({ spoken: (values: unknown[]) => `nutrition:${values.length}` }) },
    '../lib/planningNutrition': planningNutrition,
    '../lib/successHaptic': { successHaptic: () => undefined },
    '../context/AuthContext': { useAuth: () => ({ serverUrl: 'https://synthetic.example', token: 'fixture' }) },
    '../lib/appAlert': { AppAlert: { alert: (...args: string[]) => { notices.push(args); } } },
    '../lib/civilDate': { formatCivilDate }, '../lib/mealPlanPresentation': mealPresentation,
    '../lib/mealRecipeEligibility': eligibility,
    '../lib/mealieApi': { api: { getMealPlans: readWeek,
      replaceMealPlanRecipe: async (expected: MealPlanEntry, recipeId: string) => { replacements.push({ expected, recipeId }); },
      createMealPlan: (data: CreateMealPlanEntry) => new Promise<void>((resolve, reject) => requests.push({ data, resolve, reject })) } },
    '../theme': { typography: { size: {}, weight: {} }, useTheme: () => ({ colors: {} }), useThemedStyles: () => ({}) },
  }));
  const renderMeals = planningDayMealsRenderer<Element['props'], Element>(dependencies);
  const exports = {};
  vm.runInNewContext(source, { exports, Date: FixedDate, Intl, Error,
    setTimeout: (callback: () => void, ms: number) => { assert.ok(ms > 0 && ms < 1000); timers.add(callback); return callback; },
    clearTimeout: (callback: () => void) => timers.delete(callback),
    require: (name: string) => {
    assert.ok(dependencies.has(name), `Unexpected runtime dependency: ${name}`);
    return dependencies.get(name);
  } });
  // SAFETY: the actual component module is evaluated with only platform/API boundaries replaced.
  const module = exports as TestModule;
  const render = (next?: Partial<Props>) => {
    props = { ...props, ...next };
    let passes = 0;
    do {
      assert.ok(passes++ < 10, 'Component must settle after layout effects');
      dirty = false;
      cursor = 0;
      tree = module.default(props);
      while (pendingEffects.length) pendingEffects.shift()!();
    } while (dirty);
  };
  const nodes = (node = tree): Element[] => {
    const children = Array.isArray(node.props.children) ? node.props.children.flat(Infinity) : [node.props.children];
    if (node.props.actions) children.push(node.props.actions);
    // AppSheet's header confirm, read as the button it draws.
    if (node.props.confirm) children.push({ type: 'HeaderConfirm', props: node.props.confirm });
    return [node, ...children.filter((child): child is Element => Boolean(child && Object.hasOwn(child, 'props'))).flatMap(child => nodes(child))];
  };
  const press = (label: string) => {
    const element = nodes().find(node => node.props.label === label || node.props.accessibilityLabel === label);
    assert.ok(element?.props.onPress, `Missing action: ${label}`);
    element.props.onPress();
  };
  const mealChoices = () => nodes().map(node => node.props.accessibilityLabel)
    .filter((label): label is string => Boolean(label?.startsWith('mealPlan.mealTypes.')));
  const pressMeal = (type: mealPresentation.MealDestination) => {
    const label = type === 'snack' ? 'mealPlan.addSnack' : mealChoices().find(choice => choice.split(' · ')[0] === `mealPlan.mealTypes.${type}`);
    assert.ok(label, `Missing meal: ${type}`);
    press(label);
  };
  render();
  await drain(); render();
  return { requests, replacements, notices, announcements, timers,
    finishFeedback: () => { for (const callback of timers) { timers.delete(callback); callback(); } },
    // The header's success mark (an image) replaces the submit button.
    get feedback() { const slot = tree.props.actions; return slot?.props.accessibilityRole === 'image' ? slot.props.accessibilityLabel : undefined; },
    render: async (next?: Partial<Props>) => { render(next); await drain(); render(); }, press, pressMeal, calendar: module.calendar,
    get submitDisabled() { return tree.props.confirm?.disabled; },
    setNow: (next: Date) => { clock = next; },
    close: () => tree.props.onClose?.(),
    get mealChoices() { return mealChoices(); },
    get thumbnails() { return nodes().filter(node => node.type === 'PlanningRecipeThumbnail'); },
    get previews() {
      return nodes().filter(node => node.props.accessibilityState?.selected)
        .map(node => ({ label: node.props.accessibilityLabel,
          photo: nodes(node).find(child => child.type === 'PlanningRecipeThumbnail')?.props.recipe?.image }));
    },
    get days() { return nodes().filter(node => node.props.accessibilityRole === 'radio'); },
    get dayStrip() { return nodes().find(node => node.type === 'ScrollView')!; },
    get alerts() { return nodes().filter(node => node.props.accessibilityRole === 'alert' || (node.type === 'SheetNote' && node.props.alert)); },
    get busy() { return tree.props.busy; },
    get closes() { return closes; },
    get updatesAfterUnmount() { return updatesAfterUnmount; },
    unmount: () => { effects.forEach(effect => effect.cleanup?.()); unmounted = true; },
  };
}

test('opening, choosing a date/type, shifting weeks and cancellation never write', async () => {
  const h = await harness();
  assert.equal(h.days.length, 7);
  assert.equal(h.days.filter(day => day.props.accessibilityState?.checked).length, 1);
  h.days[3].props.onPress?.(); await h.render();
  h.press('mealPlan.mealTypes.lunch'); await h.render();
  h.press('recipePlan.nextWeek'); await h.render();
  h.press('recipePlan.previousWeek'); await h.render();
  h.close();
  assert.equal(h.closes, 1);
  assert.deepEqual(h.requests, []);
});

test('both week arrows select Monday, including across a year boundary', async () => {
  const h = await harness(new Date(2026, 11, 31, 18));
  const selected = () => h.days.filter(day => day.props.accessibilityState?.checked).map(day => day.props.accessibilityLabel);
  assert.deepEqual(selected(), ['jeudi 31 décembre 2026']);
  h.press('recipePlan.nextWeek'); await h.render();
  assert.deepEqual(selected(), ['lundi 4 janvier 2027']);
  h.days[6].props.onPress?.(); await h.render();
  h.press('recipePlan.previousWeek'); await h.render();
  assert.deepEqual(selected(), ['lundi 28 décembre 2026']);
  assert.deepEqual(h.requests, []);
});

test('the chosen day is revealed only after measurement and follows variable chip and viewport widths', async () => {
  const h = await harness();
  h.days[3].props.onPress?.(); await h.render();
  const positions: Array<{ x: number; animated: boolean }> = [];
  h.dayStrip.props.ref!.current = { scrollTo: position => positions.push(position) };
  const layout = (x: number, width: number) => ({ nativeEvent: { layout: { x, y: 0, width, height: 80 } } });
  h.dayStrip.props.onLayout?.(layout(0, 280));
  h.dayStrip.props.onContentSizeChange?.(700, 80);
  assert.equal(positions.length, 0, 'An unmeasured selected day must not use an assumed chip width');
  h.days[3].props.onLayout?.(layout(360, 100));
  assert.deepEqual({ ...positions.at(-1) }, { x: 270, animated: false });
  h.days[3].props.onLayout?.(layout(410, 140));
  assert.deepEqual({ ...positions.at(-1) }, { x: 340, animated: false }, 'Text reflow changes the target using actual geometry');
  h.dayStrip.props.onLayout?.(layout(0, 180));
  assert.deepEqual({ ...positions.at(-1) }, { x: 390, animated: false });
  h.dayStrip.props.onLayout?.(layout(0, 700));
  assert.deepEqual({ ...positions.at(-1) }, { x: 0, animated: false }, 'A week that fits stays centered as a group');
  h.press('recipePlan.nextWeek'); await h.render();
  const count = positions.length;
  h.dayStrip.props.onContentSizeChange?.(700, 80);
  assert.equal(positions.length, count, 'A new week waits for its own day measurement');
  assert.deepEqual(h.requests, []);
});

test('only explicit Add writes the chosen calendar date, recipe and meal; repeated taps are locked', async () => {
  const h = await harness();
  h.days[3].props.onPress?.(); await h.render();
  h.press('mealPlan.mealTypes.lunch'); await h.render();
  h.press('recipePlan.add'); h.press('recipePlan.add'); await h.render();
  assert.equal(h.requests.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests[0].data)), { date: '2026-10-22', entryType: 'lunch', recipeId: 'synthetic-recipe' });
  assert.equal(h.busy, true);
  h.close();
  assert.equal(h.closes, 0, 'Cancel is blocked while saving');
  h.requests[0].resolve(); await drain();
  h.press('recipePlan.add'); await h.render();
  assert.equal(h.requests.length, 1, 'Completed generation stays locked until reopening');
  assert.equal(h.feedback, 'recipePlan.addedTitle');
  assert.deepEqual(h.announcements, ['recipePlan.addedTitle']);
  assert.equal(h.busy, true);
  assert.equal(h.closes, 0);
  h.finishFeedback();
  assert.equal(h.closes, 1);
  assert.equal(h.notices.length, 0);
});

test('only the three daily meals and optional snack are destinations and submit unchanged', async () => {
  for (const entryType of MEAL_DESTINATIONS) {
    const h = await harness();
    h.pressMeal(entryType); await h.render();
    h.press('recipePlan.add');
    assert.equal(h.requests[0].data.entryType, entryType);
    assert.deepEqual(Object.keys(h.requests[0].data).sort(), ['date', 'entryType', 'recipeId']);
    h.requests[0].resolve(); await drain();
  }
});

test('a failed Add shows an inline error and permits an explicit retry', async () => {
  const h = await harness();
  h.press('recipePlan.add');
  h.requests[0].reject(new Error('Synthetic network failure')); await drain(); await h.render();
  assert.equal(h.busy, false);
  assert.equal(h.alerts.length, 1);
  assert.equal(h.feedback, undefined);
  assert.equal(h.timers.size, 0);
  assert.equal(h.closes, 0);
  assert.equal(h.notices.length, 0);
  assert.equal(h.requests.length, 1, 'No automatic retry');
  h.press('recipePlan.add');
  assert.equal(h.requests.length, 2);
  h.requests[1].resolve(); await drain(); await h.render();
  assert.equal(h.alerts.length, 0);
  h.finishFeedback();
  assert.equal(h.closes, 1);
});

test('a sheet dragged away during a write closes once it settles, a failure reported in an alert', async () => {
  const h = await harness();
  h.press('recipePlan.add');
  h.close();
  assert.equal(h.closes, 0, 'The write is never abandoned halfway');
  h.requests[0].reject(new Error('Synthetic network failure')); await drain(); await h.render();
  assert.equal(h.closes, 1);
  assert.deepEqual(h.notices, [['common.error', 'Synthetic network failure']]);
  assert.equal(h.requests.length, 1, 'No automatic retry');
});

test('a pending success dismissal cannot close the next opening or an unmounted dialog', async () => {
  for (const reopen of [true, false]) {
    const h = await harness();
    h.press('recipePlan.add'); h.requests[0].resolve(); await h.render();
    assert.equal(h.timers.size, 1);
    const [oldDismiss] = h.timers;
    if (reopen) {
      await h.render({ visible: false }); await h.render({ visible: true });
      assert.equal(h.feedback, undefined);
      assert.deepEqual(h.announcements, ['recipePlan.addedTitle']);
    } else h.unmount();
    assert.equal(h.timers.size, 0);
    oldDismiss();
    assert.equal(h.closes, 0);
  }
});

for (const result of ['success', 'failure'] as const) {
  test(`late ${result} after closing cannot close or notify the next dialog`, async () => {
    const h = await harness();
    h.press('recipePlan.add');
    await h.render({ visible: false });
    await h.render({ visible: true, recipe: { id: 'second-recipe', name: 'Second recipe', recipeCategory: [{ name: 'Dinner', slug: 'dinner' }] } });
    h.press('recipePlan.add');
    assert.equal(h.requests.length, 1, 'Previous write stays locked across lifecycle changes');
    if (result === 'success') h.requests[0].resolve(); else h.requests[0].reject(new Error('Old failure'));
    await drain(); await h.render();
    assert.equal(h.closes, 0);
    assert.equal(h.notices.length, 0);
    assert.equal(h.alerts.length, 0);
    h.press('recipePlan.add');
    assert.equal(h.requests[1].data.recipeId, 'second-recipe');
    assert.equal(h.requests[1].data.date, '2026-10-19');
    assert.equal(h.requests[1].data.entryType, 'dinner');
    h.requests[1].resolve(); await drain();
  });
}

test('settling a pending Add after unmount performs no UI updates or notices', async () => {
  const h = await harness();
  h.press('recipePlan.add'); h.unmount();
  h.requests[0].resolve(); await drain();
  assert.equal(h.updatesAfterUnmount, 0);
  assert.equal(h.closes, 0);
  assert.deepEqual(h.notices, []);
});

test('reopening resets previous date/type and allows a fresh explicit addition', async () => {
  const h = await harness();
  h.press('recipePlan.nextWeek'); await h.render();
  h.press('mealPlan.addSnack'); await h.render();
  h.press('recipePlan.add');
  h.requests[0].resolve(); await drain();
  await h.render({ visible: false }); await h.render({ visible: true });
  h.press('recipePlan.add');
  assert.equal(h.requests.length, 2);
  assert.equal(h.requests[1].data.date, '2026-10-19');
  assert.equal(h.requests[1].data.entryType, 'dinner');
  h.requests[1].resolve(); await drain();
});

test('calendar helpers retain local dates through year boundaries and noon across clock changes', async () => {
  const { calendar } = await harness();
  assert.equal(formatCivilDate(calendar.monday(new Date(2027, 0, 1, 1))), '2026-12-28');
  assert.equal(formatCivilDate(calendar.moveDays(new Date(2026, 11, 31, 23), 1)), '2027-01-01');
  for (const date of [new Date(2026, 2, 28, 23), new Date(2026, 9, 24, 23)]) {
    const next = calendar.moveDays(date, 1);
    assert.equal(next.getDate(), date.getDate() + 1);
    assert.equal(next.getHours(), 12);
    assert.equal(date.getHours(), 23, 'Calendar helpers do not mutate their input');
  }
});


test('dessert and drink recipes choose a real meal rather than a course destination', async () => {
  for (const course of ['dessert', 'drink']) {
    const h = await harness();
    await h.render({ recipe: { id: `${course}-recipe`, name: `${course} recipe`, recipeCategory: [{ name: course, slug: course }] } });
    assert.deepEqual(h.mealChoices.map(label => label.split(' · ')[0]), MAIN_MEAL_TYPES.map(type => `mealPlan.mealTypes.${type}`));
    h.press('mealPlan.mealTypes.lunch'); await h.render();
    assert.equal(h.requests.length, 0);
    h.press('recipePlan.add');
    assert.equal(h.requests[0].data.entryType, 'lunch');
    assert.equal(h.requests[0].data.recipeId, `${course}-recipe`);
    h.requests[0].resolve(); await drain();
  }
});

for (const category of ['breakfast', 'lunch', 'dinner', 'dessert', 'uncategorized']) {
  test(`a ${category} recipe can be manually assigned to any meal without rewriting its categories`, async () => {
    for (const destination of MEAL_DESTINATIONS) {
      const h = await harness();
      const recipe = { id: 'synthetic-recipe', name: 'Synthetic recipe', recipeCategory: category === 'uncategorized' ? [] : [{ name: category, slug: category }] };
      const before = JSON.stringify(recipe);
      await h.render({ recipe });
      assert.deepEqual(h.mealChoices.map(label => label.split(' · ')[0]), MAIN_MEAL_TYPES.map(type => `mealPlan.mealTypes.${type}`));
      h.pressMeal(destination); await h.render();
      assert.equal(h.requests.length, 0, 'Picking a meal remains local');
      h.press('recipePlan.add');
      assert.deepEqual({ ...h.requests[0].data }, { date: '2026-10-19', entryType: destination, recipeId: recipe.id });
      assert.equal(JSON.stringify(recipe), before);
      h.requests[0].resolve(); await drain();
    }
  });
}

for (const currentDay of [new Date(2026, 9, 24, 23, 55), new Date(2026, 10, 1, 1, 5), new Date(2027, 0, 1, 8)]) {
  test(`opening preselects the actual local day ${formatCivilDate(currentDay)} and reveals it after measurement`, async () => {
    const h = await harness(currentDay);
    const label = currentDay.toLocaleDateString('fr', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const selected = h.days.findIndex(day => day.props.accessibilityState?.checked);
    assert.equal(h.days.filter(day => day.props.accessibilityState?.checked).length, 1);
    assert.equal(h.days[selected].props.accessibilityLabel, label);
    const positions: Array<{ x: number; animated: boolean }> = [];
    h.dayStrip.props.ref!.current = { scrollTo: position => positions.push(position) };
    h.dayStrip.props.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 280, height: 80 } } });
    h.dayStrip.props.onContentSizeChange?.(552, 80);
    h.days.forEach((day, index) => day.props.onLayout?.({ nativeEvent: { layout: { x: index * 80, y: 0, width: 72, height: 80 } } }));
    assert.deepEqual({ ...positions.at(-1) }, { x: Math.min(552 - 280, Math.max(0, selected * 80 - 104)), animated: false });
    assert.equal(h.requests.length, 0);
  });
}

test('reopening after midnight selects the new current day instead of the previous draft', async () => {
  const h = await harness(new Date(2026, 9, 31, 23, 59));
  h.press('recipePlan.nextWeek'); await h.render();
  h.days[2].props.onPress?.(); await h.render();
  h.close(); await h.render({ visible: false });
  h.setNow(new Date(2026, 10, 1, 0, 1)); await h.render({ visible: true });
  const selected = h.days.filter(day => day.props.accessibilityState?.checked);
  assert.equal(selected.length, 1);
  assert.equal(selected[0].props.accessibilityLabel, 'dimanche 1 novembre 2026');
  assert.equal(h.requests.length, 0);
});

test('an unchanged recipe category array from a parent render cannot reset the chosen date or meal', async () => {
  const h = await harness();
  h.days[4].props.onPress?.(); await h.render();
  h.press('mealPlan.mealTypes.breakfast'); await h.render();
  await h.render({ recipe: { id: 'synthetic-recipe', name: 'Synthetic recipe', recipeCategory: ['breakfast', 'lunch', 'dinner'].map(name => ({ name, slug: name })) } });
  assert.equal(h.days[4].props.accessibilityState?.checked, true);
  h.press('recipePlan.add');
  assert.equal(h.requests[0].data.date, '2026-10-23');
  assert.equal(h.requests[0].data.entryType, 'breakfast');
});

const occupied: MealPlanEntry = { id: 10, date: '2026-10-19', entryType: 'dinner', title: 'Soupe', recipeId: 'soup',
  groupId: 'g', householdId: 'h', userId: 'u' };

test('one local preview follows the selected meal, snack or replacement before submission', async () => {
  const h = await harness(today, async () => ({ items: [occupied] }));
  await h.render({ recipe: { id: 'curry', name: 'Curry', image: 'v2', recipeCategory: [{ name: 'Lunch', slug: 'lunch' }] } });
  const expected = (type: string, description = 'Curry') => [{ label: `mealPlan.mealTypes.${type} · ${description}`, photo: 'v2' }];
  assert.deepEqual(h.previews, expected('lunch'));
  h.press('mealPlan.mealTypes.breakfast'); await h.render();
  assert.deepEqual(h.previews, expected('breakfast'));
  h.press('mealPlan.addSnack'); await h.render();
  assert.deepEqual(h.previews, expected('snack'));
  h.press('mealPlan.mealTypes.dinner · Soupe'); await h.render();
  assert.deepEqual(h.previews, expected('dinner', 'Curry · À la place de « Soupe »'));
  h.press('mealPlan.mealTypes.lunch'); await h.render();
  assert.deepEqual(h.previews, expected('lunch'));
  assert.ok(h.mealChoices.includes('mealPlan.mealTypes.dinner · Soupe'), 'Moving the preview restores the previously planned dish');
  h.close();
  assert.equal(h.requests.length, 0);
  assert.equal(h.replacements.length, 0);
});

test('planned photos receive the active session across the dialog portal and snacks require an explicit choice', async () => {
  const soup = { id: 'soup', name: 'Soupe', image: '4', slug: 'soupe', userId: 'u', groupId: 'g', recipeCategory: [], tags: [] };
  const h = await harness(today, async () => ({ items: [{ ...occupied, recipe: soup }] }));
  await h.render({ recipe: { id: 'new', name: 'Nouvelle recette', recipeCategory: [] } });
  assert.equal(h.thumbnails.length, 1);
  const thumbnail = h.thumbnails[0].props;
  assert.equal(thumbnail.recipe, soup);
  assert.equal(thumbnail.serverUrl, 'https://synthetic.example');
  assert.equal(thumbnail.token, 'fixture');
  assert.ok(!h.mealChoices.includes('mealPlan.mealTypes.snack'));
  assert.equal(h.submitDisabled, true, 'An occupied dinner must not silently select a snack');
  h.press('mealPlan.addSnack'); await h.render();
  assert.equal(h.submitDisabled, false);
  assert.equal(h.requests.length, 0);
  h.press('recipePlan.add');
  assert.equal(h.requests[0].data.entryType, 'snack');
  h.requests[0].resolve(); await drain();
});

test('preview shows just the selected day, allows selecting a particular snack and writes only after Replace', async () => {
  const snack = { ...occupied, id: 12, entryType: 'snack' as const, recipeId: 'fruit', title: 'Fruit' };
  const reads: string[] = [];
  const h = await harness(today, async start => {
    reads.push(start);
    return { items: [occupied, { ...snack, id: 11, title: 'Yaourt' }, snack,
      { ...occupied, id: 13, date: '2026-10-20', title: 'Pizza' }] };
  });
  assert.equal(h.submitDisabled, true, 'An occupied suggested meal does not opt into replacement');
  assert.ok(h.mealChoices.includes('mealPlan.mealTypes.dinner · Soupe'));
  h.press('mealPlan.mealTypes.snack · Fruit'); await h.render();
  assert.equal(h.submitDisabled, false);
  assert.deepEqual(h.replacements, []);
  h.days[1].props.onPress?.(); await h.render();
  assert.ok(!h.mealChoices.includes('mealPlan.mealTypes.snack · Fruit'));
  assert.ok(h.mealChoices.includes('mealPlan.mealTypes.dinner · Pizza'));
  assert.equal(h.submitDisabled, true);
  h.days[0].props.onPress?.(); await h.render();
  assert.deepEqual(reads, ['2026-10-19'], 'Switching within the loaded week is immediate');
  h.press('mealPlan.mealTypes.snack · Fruit'); await h.render();
  h.press('recipePlan.replace'); h.press('recipePlan.replace'); await h.render();
  assert.deepEqual(h.replacements, [{ expected: snack, recipeId: 'synthetic-recipe' }]);
  assert.deepEqual(h.requests, []);
  assert.equal(h.feedback, 'recipePlan.replacedTitle');
  assert.equal(h.closes, 0);
  h.finishFeedback();
  assert.equal(h.closes, 1);
  assert.deepEqual(h.notices, []);
});

test('the same recipe and a planning note are read-only while a further snack can still be added', async () => {
  const h = await harness(today, async () => ({ items: [{ ...occupied, recipeId: 'synthetic-recipe' },
    { ...occupied, id: 11, recipeId: undefined, title: 'Note' },
    { ...occupied, id: 12, entryType: 'snack' }] }));
  h.press('mealPlan.mealTypes.dinner · Soupe · recipePlan.alreadyPlanned');
  h.press('mealPlan.mealTypes.dinner · Note'); await h.render();
  assert.equal(h.submitDisabled, true);
  h.press('mealPlan.addSnack'); await h.render();
  h.press('recipePlan.add');
  assert.equal(h.requests[0].data.entryType, 'snack');
  assert.deepEqual(h.replacements, []);
  h.requests[0].resolve(); await drain();
});

test('late week reads and failed loads never expose stale slots or enable a write', async () => {
  let finishFirst!: (page: { items: MealPlanEntry[] }) => void;
  let attempts = 0;
  const h = await harness(today, start => {
    if (start === '2026-10-19') return new Promise(resolve => { finishFirst = resolve; });
    if (++attempts === 1) return Promise.reject(new Error('offline'));
    return Promise.resolve({ items: [{ ...occupied, title: 'Pizza', date: '2026-10-26' }] });
  });
  assert.equal(h.submitDisabled, true);
  h.press('recipePlan.nextWeek'); await h.render();
  assert.equal(h.alerts.length, 1);
  finishFirst({ items: [occupied] }); await h.render();
  assert.equal(h.submitDisabled, true);
  h.press('recipePlan.add');
  assert.deepEqual(h.requests, []);
  h.press('common.retry'); await h.render();
  assert.ok(h.mealChoices.includes('mealPlan.mealTypes.dinner · Pizza'));
  assert.equal(h.alerts.length, 0);
});
