import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { planningDayMealsRenderer } from './helpers/planningDayMeals';
import ts from 'typescript';
import { formatCivilDate } from '../src/lib/civilDate';
import * as dateFormat from '../src/lib/dateFormat';
import * as calendar from '../src/lib/mealPlanCalendar';
import * as presentation from '../src/lib/mealPlanPresentation';
import * as repeatLib from '../src/lib/mealPlanRepeat';
import * as planningNutrition from '../src/lib/planningNutrition';
import * as planPortions from '../src/lib/planPortions';
import * as mealHoursLib from '../src/lib/notifications/mealHours';
import * as eligibility from '../src/lib/mealRecipeEligibility';
import { MealSlotOccupiedError, mealSlotOccupied } from '../src/lib/mealPlanSlots';
import * as tokens from '../src/theme/tokens';
import type { CreateMealPlanEntry, MealPlanEntry, RecipeSummary } from '../src/types';

type Child = Element | string | number | boolean | null | undefined | Child[];
interface Element {
  type: string;
  key?: string;
  props: {
    children?: Child;
    recipe?: RecipeSummary;
    compact?: boolean;
    actions?: Child;
    leading?: Child;
    label?: string;
    accessibilityLabel?: string;
    accessibilityRole?: string;
    accessibilityValue?: { text?: string };
    accessibilityState?: { selected?: boolean; checked?: boolean };
    ref?: { current: { scrollTo: (position: ScrollPosition) => void } | null };
    horizontal?: boolean;
    title?: string;
    onLayout?: (event: { nativeEvent: { layout: { x: number; y: number; width: number; height: number } } }) => void;
    onContentSizeChange?: (width: number, height: number) => void;
    onScrollBeginDrag?: () => void;
    onScroll?: (event: { nativeEvent: { contentOffset: { y: number } } }) => void;
    onPress?: () => void;
    onRequestClose?: () => void;
    onClose?: () => void;
    top?: Child;
    onChangeText?: (text: string) => void;
    onChange?: { (plan: repeatLib.RepeatPlan): void; (meal: string): void };
    disabled?: boolean;
    visible?: boolean;
    value?: string;
    loading?: boolean;
    refreshControl?: Element;
    refreshing?: boolean;
    segments?: { value: string; label: string; disabled?: boolean }[];
  };
}
interface ScrollPosition { x?: number; y?: number; animated: boolean }
interface NavigationParams { screen: string; params: { slug: string; name: string } }
interface AlertAction { text: string; style?: string; selected?: boolean; disabled?: boolean; onPress?: () => void | Promise<void> }
interface Notice { title: string; message?: string; actions?: AlertAction[]; options?: { presentation?: string } }
interface EffectSlot { deps: readonly unknown[]; cleanup?: () => void }
interface TestModule { default: () => Element }
function isElement(child: Child): child is Element {
  // eslint-disable-next-line anti-slop/no-runtime-typeof -- Narrow literal text versus an actual JSX element.
  return Boolean(child && typeof child === 'object' && !Array.isArray(child) && Object.hasOwn(child, 'props'));
}
const transpile = (path: string) => ts.transpileModule(readFileSync(path, 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const source = transpile('src/screens/MealPlanScreen.tsx');
// The add sheet lives in a hook shared with Today on Recipes; it runs inline with the same mocks.
const planningAddSource = transpile('src/hooks/usePlanningAdd.tsx');
const sameDeps = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((item, index) => Object.is(item, b[index]));
const drain = () => new Promise<void>(resolve => setImmediate(resolve));
const today = new Date(2026, 9, 19, 9, 30);
class FixedDate extends Date {
  constructor(value?: string | number | Date) { super(value === undefined ? today.getTime() : value instanceof Date ? value.getTime() : value); }
}

interface SwipeHandlers {
  update?: (event: { translationX: number }) => void;
  end?: (event: { translationX: number; velocityX: number }) => void;
}
interface TimingConfig { duration: number }
function entry(id: number, entryType: MealPlanEntry['entryType'], title: string, date = '2026-10-19'): MealPlanEntry {
  return { id, entryType, title, date, text: `Preserved text ${id}`, groupId: 'synthetic-group', householdId: 'synthetic-household', userId: 'synthetic-user' };
}
const fullDate = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('fr', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const syntheticNutrition = { calories: '420', proteinContent: '25', carbohydrateContent: '40', fatContent: '12' };
const mealHourSettings = { mealHours: { breakfast: '08:00', lunch: '12:30', dinner: '19:30' }, mealHoursByDay: {} };
const mealGlyphs = new Map([['breakfast', 'croissant'], ['lunch', 'salad'], ['dinner', 'soup'], ['snack', 'cookie']]);
const addLabel = (type: presentation.MealDestination, date = '2026-10-19') => `${type === 'snack' ? 'mealPlan.addSnack' : `mealPlan.addToMeal:mealPlan.mealTypes.${type}`} · ${fullDate(date)}`;
const dayMenuLabel = (date: string) => `mealPlan.dayActions:${fullDate(date)}`;

function harness(initial: MealPlanEntry[] = [], initialView: 'expanded' | 'compact' = 'expanded', reducedMotion = false) {
  let entries = [...initial];
  const slots: unknown[] = [];
  const pendingEffects: Array<() => void> = [];
  const effects = new Set<EffectSlot>();
  const notices: Notice[] = [];
  const requests: Array<{ data: CreateMealPlanEntry; preview?: Pick<MealPlanEntry, 'recipe' | 'title'>; resolve: () => void; reject: (error: Error) => void }> = [];
  const nutritionReads: boolean[] = [];
  const searches: Array<{ meal: presentation.MealDestination; term: string; resolve: (items: RecipeSummary[]) => void; reject: (error: Error) => void }> = [];
  const randomRequests: Array<{ meal: presentation.MealDestination; resolve: (recipe: RecipeSummary | null) => void; reject: (error: Error) => void }> = [];
  const searchTimers = new Map<number, () => void>();
  let nextSearchTimer = 0;
  const moves: Array<{ entry: MealPlanEntry; destination: presentation.MealDestination; resolve: () => void; reject: (error: Error) => void }> = [];
  const removals: number[] = [];
  const removeRequests: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];
  const weeks: string[] = [];
  const scrolls: Array<{ surface: 'dates' | 'agenda'; position: ScrollPosition }> = [];
  const viewRequests: Array<{ view: 'expanded' | 'compact'; resolve: () => void; reject: (error: Error) => void }> = [];
  const navigations: Array<{ route: string; params: NavigationParams }> = [];
  let view = initialView;
  let viewSaving = false;
  let planLoading = false;
  let planHasLoaded = true;
  let planError: string | null = null;
  let viewReady = true;
  let cursor = 0;
  let dirty = false;
  let unmounted = false;
  let updatesAfterUnmount = 0;
  let tree: Element;
  let refreshes = 0;
  let focusChecks = 0;
  let focused = true;
  let offeredRecipe = '';
  const swipe: SwipeHandlers = {};
  const pan = {
    runOnJS: () => pan, activeOffsetX: () => pan, failOffsetY: () => pan,
    onUpdate: (handler: typeof swipe.update) => { swipe.update = handler; return pan; },
    onEnd: (handler: typeof swipe.end) => { swipe.end = handler; return pan; },
  };
  // SAFETY: every hook position has a stable type and is initialized before reading.
  const slot = <T>(index: number): T => slots[index] as T;
  const effect = (callback: () => void | (() => void), deps: readonly unknown[]) => {
    const index = cursor++;
    const previous = slot<EffectSlot | undefined>(index);
    if (previous && sameDeps(previous.deps, deps)) return;
    const state: EffectSlot = { deps };
    slots[index] = state;
    effects.add(state);
    pendingEffects.push(() => {
      previous?.cleanup?.();
      if (previous) effects.delete(previous);
      const cleanup = callback();
      if (cleanup) state.cleanup = cleanup;
    });
  };
  const memo = <T>(factory: () => T, deps: readonly unknown[]) => {
    const index = cursor++;
    const previous = slot<{ deps: readonly unknown[]; value: T } | undefined>(index);
    if (!previous || !sameDeps(previous.deps, deps)) slots[index] = { deps, value: factory() };
    return slot<{ value: T }>(index).value;
  };
  const react = {
    useState<T extends string | number | boolean | null | Date | RecipeSummary[]>(initialValue: T | (() => T)) {
      const index = cursor++;
      // eslint-disable-next-line anti-slop/no-runtime-typeof
      if (!(index in slots)) slots[index] = typeof initialValue === 'function' ? initialValue() : initialValue;
      return [slot<T>(index), (next: T | ((previous: T) => T)) => {
        if (unmounted) updatesAfterUnmount++;
        // eslint-disable-next-line anti-slop/no-runtime-typeof
        const value = typeof next === 'function' ? next(slot<T>(index)) : next;
        if (!Object.is(value, slots[index])) { slots[index] = value; dirty = true; }
      }] as const;
    },
    useRef<T>(initialValue: T) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initialValue };
      return slot<{ current: T }>(index);
    },
    useMemo: memo,
    useCallback<T>(callback: T, deps: readonly unknown[]) { return memo(() => callback, deps); },
    useEffect: effect,
    useLayoutEffect: effect,
  };
  const refresh = async () => { refreshes++; };
  const refreshIfChanged = async () => { focusChecks++; };
  const t = (key: string, values?: { meal?: string; name?: string; date?: string }) => `${key}${values?.meal ? `:${values.meal}` : values?.name ? `:${values.name}` : values?.date ? `:${values.date}` : ''}`;
  const setView = (next: 'expanded' | 'compact') => new Promise<void>((resolve, reject) => {
    if (viewSaving || unmounted) { resolve(); return; }
    const previous = view;
    view = next;
    viewSaving = true;
    viewRequests.push({ view: next, reject: cause => { view = previous; viewSaving = false; reject(cause); }, resolve: () => {
      viewSaving = false;
      resolve();
    } });
  });
  const addEntry = (data: CreateMealPlanEntry, preview?: Pick<MealPlanEntry, 'recipe' | 'title'>) => new Promise<void>((resolve, reject) => requests.push({ data, preview, reject, resolve: () => {
    entries = [...entries, entry(1000 + requests.length, data.entryType, data.title ?? data.recipeId ?? '', data.date)];
    resolve();
  } }));
  const moveEntry = (item: MealPlanEntry, destination: presentation.MealDestination) => new Promise<void>((resolve, reject) => moves.push({ entry: item, destination, reject, resolve: () => {
    entries = entries.map(existing => existing.id === item.id ? { ...existing, entryType: destination } : existing);
    resolve();
  } }));
  const jsx = (type: string, props: Element['props'], key?: string): Element => type === 'PlanningDayMeals' ? renderMeals(props)
    : { type, key, props: type === 'PlanningRecipeChoice' ? { ...props, children: { type: 'Text', props: { children: props.recipe?.name } } } : props };
  const dependencies = new Map<string, unknown>(Object.entries({
    '../components/RandomWeekDialog': { __esModule: true, default: 'RandomWeekDialog' },
    '../components/MealHoursDialog': { __esModule: true, default: 'MealHoursDialog' },
    '../hooks/useMealHours': { useMealHours: () => ({ hours: mealHourSettings,
      saving: false, changeHour: async () => true, resetDay: async () => true }) },
    '../lib/notifications/mealHours': mealHoursLib,
    '../components/AppCard': { __esModule: true, default: 'AppCard' },
    '../components/PlanningRepeat': { __esModule: true, default: 'PlanningRepeat' },
    '../lib/mealPlanRepeat': repeatLib,
    '../lib/successHaptic': { successHaptic: () => undefined },
    'react-native-gesture-handler': { Gesture: { Pan: () => pan }, GestureDetector: 'GestureDetector' },
    'react-native-reanimated': { __esModule: true, default: { View: 'Animated.View' }, useSharedValue: (value: number) => ({ value }),
      useAnimatedStyle: () => ({}), withTiming: (value: number, _config?: TimingConfig, done?: (finished: boolean) => void) => { done?.(true); return value; } },
    'react-native-worklets': { scheduleOnRN: (callback: (...values: unknown[]) => void, ...values: unknown[]) => callback(...values) },
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '../components/DelayedSpinner': { __esModule: true, default: 'DelayedSpinner' },
    'react-native': { AccessibilityInfo: { announceForAccessibility: () => undefined }, Keyboard: { dismiss: () => undefined }, ActivityIndicator: 'ActivityIndicator', FlatList: 'FlatList', ScrollView: 'ScrollView', Text: 'Text', TextInput: 'TextInput', TouchableOpacity: 'TouchableOpacity', View: 'View', KeyboardAvoidingView: 'KeyboardAvoidingView', Platform: { OS: 'ios' }, StyleSheet: { create: () => ({}) } },
    'react-i18next': { useTranslation: () => ({ t, i18n: { language: 'fr', resolvedLanguage: 'fr' } }) },
    '@react-navigation/native': { useNavigation: () => ({ navigate: (route: string, params: NavigationParams) => navigations.push({ route, params }) }), useFocusEffect: (callback: () => void) => effect(() => { if (focused) callback(); }, [callback, focused]) },
    '../navigation/sheetFocus': { useFocusEffectBesideSheets: (callback: () => void) => effect(() => { if (focused) callback(); }, [callback, focused]) },
    '@react-navigation/bottom-tabs': { useBottomTabBarHeight: () => 64 },
    '../navigation/tabBarMinimize': { useTabBarScroll: () => () => undefined },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) },
    '../components/AppIcon': { __esModule: true, default: 'AppIcon' }, '../components/MealLabel': { __esModule: true, default: 'MealLabel' }, '../components/ActionButton': { __esModule: true, default: 'ActionButton' },
    '../components/ScreenHeading': { __esModule: true, default: 'ScreenHeading' }, '../components/AppSheet': { __esModule: true, default: 'AppSheet' },
    '../lib/categoryLabel': { mealIcon: (type: string) => mealGlyphs.get(type) },
    '../components/PlanningRecipeThumbnail': { __esModule: true, default: 'PlanningRecipeThumbnail' },
    '../components/PlanningDayMeals': { __esModule: true, default: 'PlanningDayMeals' },
    '../components/PlanningNutrition': { PlanningDayNutritionTotal: 'PlanningDayNutritionTotal', PlanningEntryNutrition: 'PlanningEntryNutrition',
      usePlanningNutritionText: () => ({ spoken: (values: unknown[]) => `nutrition:${values.length}` }) },
    '../lib/planningNutrition': planningNutrition,
    '../lib/planPortions': planPortions,
    '../hooks/usePlanPortions': { usePlanPortions: () => ({ portions: {}, setPortions: async () => true }) },
    '../hooks/usePlanningNutrition': { usePlanningNutrition: (_entries: MealPlanEntry[], enabled: boolean) => {
      nutritionReads.push(enabled);
      return () => ({ status: 'ready', nutrition: syntheticNutrition });
    } },
    '../context/AuthContext': { useAuth: () => ({ serverUrl: 'https://synthetic.example', token: 'fixture' }) },
    '../components/PlanningRecipeChoice': { __esModule: true, default: 'PlanningRecipeChoice' },
    '../components/norish/Card': { Card: 'Card', CardRow: 'CardRow' },
    '../components/norish/Segmented': { Segmented: 'Segmented' },
    '../components/PlanningDayCard': { __esModule: true, default: 'PlanningDayCard' },
    '../components/FormField': { __esModule: true, default: 'FormField' },
    '../components/SafeKeyboardAvoidingView': { __esModule: true, default: 'SafeKeyboardAvoidingView' },
    '../components/SearchField': { __esModule: true, default: 'SearchField' },
    '../lib/appAlert': { AppAlert: { alert: (title: string, message?: string, actions?: AlertAction[], options?: Notice['options']) => { notices.push({ title, message, actions, options }); } } },
    '../lib/civilDate': { formatCivilDate }, '../lib/dateFormat': dateFormat, '../lib/mealPlanPresentation': presentation, '../lib/mealPlanCalendar': calendar,
    '../hooks/useReducedMotion': { useReducedMotion: () => reducedMotion },
    // No goals set: the day totals stay as they were.
    '../hooks/useNutritionGoals': { useNutritionGoals: () => ({ goals: undefined, loaded: true, save: async () => true }) },
    '../hooks/useMealPlanView': { useMealPlanView: () => ({ view, ready: viewReady, saving: viewSaving, setView }) },
    '../lib/mealRecipeEligibility': eligibility,
    '../lib/mealPlanSlots': { MealSlotOccupiedError, mealSlotOccupied },
    '../lib/mealRecipeChoices': {
      loadMealRecipes: (meal: presentation.MealDestination, term: string) => new Promise<RecipeSummary[]>((resolve, reject) => searches.push({ meal, term, resolve, reject })),
      drawMealRecipe: (meal: presentation.MealDestination) => new Promise<RecipeSummary | null>((resolve, reject) => randomRequests.push({ meal, resolve, reject })),
    },
    '../hooks/useMealPlan': { useMealPlan: (date: Date) => {
      weeks.push(formatCivilDate(date));
      return { entries, loading: planLoading, hasLoaded: planHasLoaded, error: planError, refresh, refreshIfChanged, addEntry, moveEntry, removeEntry: (id: number) => {
        removals.push(id);
        return new Promise<void>((resolve, reject) => removeRequests.push({ reject, resolve: () => {
          entries = entries.filter(item => item.id !== id);
          resolve();
        } }));
      } };
    } },
    '../theme': { ...tokens, useTheme: () => ({ colors: {}, theme: 'light' }), useThemedStyles: () => ({}) },
  }));
  const renderMeals = planningDayMealsRenderer<Element['props'], Element>(dependencies);
  const context = (exports: Partial<TestModule>) => ({ exports, Date: FixedDate, Intl, Error,
    setTimeout: (callback: () => void) => { searchTimers.set(++nextSearchTimer, callback); return nextSearchTimer; },
    clearTimeout: (timer: number) => searchTimers.delete(timer), require: (name: string) => {
    assert.ok(dependencies.has(name), `Unexpected runtime dependency: ${name}`);
    return dependencies.get(name);
  } });
  const planningAdd: Partial<TestModule> = {};
  vm.runInNewContext(planningAddSource, context(planningAdd));
  dependencies.set('../hooks/usePlanningAdd', planningAdd);
  const exports = {};
  vm.runInNewContext(source, context(exports));
  // SAFETY: this is the actual evaluated component with only platform/API boundaries replaced.
  const module = exports as TestModule;
  const render = () => {
    let passes = 0;
    do {
      assert.ok(passes++ < 10, 'Screen must settle after effects');
      dirty = false;
      cursor = 0;
      tree = module.default();
      for (const node of nodes()) {
        if (node.type === 'ScrollView' && node.props.ref) node.props.ref.current = {
          scrollTo: position => scrolls.push({ surface: node.props.horizontal ? 'dates' : 'agenda', position: { ...position } }),
        };
      }
      while (pendingEffects.length) pendingEffects.shift()!();
    } while (dirty);
  };
  const children = (child: Child): Element[] => {
    if (Array.isArray(child)) return child.flatMap(children);
    return isElement(child) ? [child] : [];
  };
  const nodes = (node = tree): Element[] => node.type === 'AppSheet' && !node.props.visible ? []
    : [node, ...children([node.props.leading, node.props.top, node.props.children, node.props.actions]).flatMap(child => nodes(child))];
  const text = (child: Child): string => {
    if (Array.isArray(child)) return child.map(text).join('');
    // A meal's name is MealLabel's label (icon + text).
    if (isElement(child)) return child.type === 'MealLabel' ? String(child.props.label) : text(child.props.children);
    return child === null || child === undefined || child === false ? '' : String(child);
  };
  const actions = (label: string) => nodes().filter(node => node.props.onPress && (node.props.label === label || node.props.accessibilityLabel === label || text(node.props.children) === label));
  const press = (label: string) => {
    const action = actions(label)[0];
    assert.ok(action?.props.onPress, `Missing action: ${label}`);
    assert.ok(!action.props.disabled, `Action is disabled: ${label}`);
    action.props.onPress();
  };
  render();
  return { render, press, actions, requests, searches, randomRequests, moves, removals, removeRequests, notices, weeks, scrolls, viewRequests, navigations,
    setLoadingState(loading: boolean, hasLoaded: boolean, error: string | null = null) { planLoading = loading; planHasLoaded = hasLoaded; planError = error; render(); },
    setViewReady(ready: boolean) { viewReady = ready; render(); },
    get repeat() { return nodes().find(node => node.type === 'PlanningRepeat'); },
    nutritionReads,
    get nodes() { return nodes(); },
    get labels() { return nodes().map(node => node.props.accessibilityLabel).filter(Boolean); },
    get valueTexts() { return nodes().map(node => node.props.accessibilityValue?.text).filter(Boolean); },
    get nutritionNodes() { return nodes().filter(node => node.type === 'PlanningEntryNutrition' || node.type === 'PlanningDayNutritionTotal'); },
    get thumbnails() { return nodes().filter(node => node.type === 'PlanningRecipeThumbnail'); },
    get headings() { return nodes().filter(node => node.props.accessibilityRole === 'header').map(node => text(node.props.children)); },
    get contents() { return nodes().filter(node => node.type === 'Text' || node.type === 'MealLabel').map(node => text(node.type === 'MealLabel' ? node : node.props.children)); },
    get refreshes() { return refreshes; },
    get focusChecks() { return focusChecks; },
    blur: () => { focused = false; render(); },
    focus: () => { focused = true; render(); },
    get agenda() { return nodes().find(node => node.type === 'ScrollView' && !node.props.horizontal); },
    get hasHorizontalScroll() { return nodes().some(node => node.type === 'ScrollView' && node.props.horizontal); },
    get screenTitle() { return nodes().find(node => node.type === 'ScreenHeading')?.props.title; },
    get days() { return nodes().filter(node => node.props.accessibilityRole === 'tab'); },
    swipeWeek: (translationX: number, velocityX = 0) => {
      nodes().find(node => node.type === 'Animated.View')?.props.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 72 } } });
      swipe.update?.({ translationX });
      swipe.end?.({ translationX, velocityX });
      render();
    },
    get cards() { return nodes().filter(node => node.type === 'PlanningDayCard' && node.props.onLayout); },
    get view() { return view; },
    get updatesAfterUnmount() { return updatesAfterUnmount; },
    modal: () => nodes().find(node => node.type === 'AppSheet'),
    chooseMeal: (type: presentation.MealDestination) => {
      const control = nodes().find(node => node.type === 'Segmented');
      const segment = control?.props.segments?.find(item => item.value === type);
      assert.ok(control?.props.onChange && segment && !segment.disabled, `Missing meal tab: ${type}`);
      control.props.onChange(type);
    },
    close: () => { const sheet = nodes().find(node => node.type === 'AppSheet'); assert.ok(sheet?.props.onClose, 'Missing open sheet'); sheet.props.onClose(); },
    layoutDay: (index: number, y: number) => {
      const card = nodes().filter(node => node.type === 'PlanningDayCard' && node.props.onLayout)[index];
      assert.ok(card?.props.onLayout, `Missing daily card: ${index}`);
      card.props.onLayout({ nativeEvent: { layout: { x: 0, y, width: 360, height: 300 } } });
    },
    layoutAgenda: (height: number) => nodes().find(node => node.type === 'ScrollView' && !node.props.horizontal)?.props.onContentSizeChange?.(360, height),
    scrollAgenda: (y: number, manual = true) => {
      const agenda = nodes().find(node => node.type === 'ScrollView' && !node.props.horizontal);
      if (manual) agenda?.props.onScrollBeginDrag?.();
      agenda?.props.onScroll?.({ nativeEvent: { contentOffset: { y } } });
    },
    offerRecipe: async (value: string) => {
      offeredRecipe = value;
      const pending = [...searchTimers.values()]; searchTimers.clear(); pending.forEach(callback => callback());
      searches.at(-1)!.resolve([{ id: value, slug: 'synthetic-choice', name: value, userId: 'synthetic-user', groupId: 'synthetic-group', tags: [],
        recipeCategory: ['breakfast', 'lunch', 'dinner'].map(name => ({ name, slug: name })) }]);
      await drain(); render();
    },
    submitOffered: () => { const action = actions(offeredRecipe)[0]; assert.ok(action?.props.onPress); if (!action.props.disabled) void action.props.onPress(); },
    offeredAction: () => actions(offeredRecipe)[0].props.onPress,
    typeSearch: (value: string) => { const input = nodes().find(node => node.type === 'SearchField'); assert.ok(input?.props.onChangeText); input.props.onChangeText(value); },
    runSearch: () => { const pending = [...searchTimers.values()]; searchTimers.clear(); pending.forEach(callback => callback()); },
    unmount: () => { unmounted = true; effects.forEach(state => state.cleanup?.()); },
  };
}

test('empty planning renders seven days with three daily meals and offers optional snacks without writes', () => {
  const h = harness();
  assert.equal(h.cards.length, 7);
  for (const type of ['breakfast', 'lunch', 'dinner']) assert.equal(h.contents.filter(text => text === `mealPlan.mealTypes.${type}`).length, 7);
  assert.equal(h.actions(addLabel('snack')).length, 1);
  assert.equal(h.days.length, 7);
  assert.equal(h.days.filter(day => day.props.accessibilityState?.selected).length, 1);
  assert.equal(h.days[0].props.accessibilityState?.selected, true, 'Planning opens on the current day');
  assert.equal(h.actions('mealPlan.today').length, 0, 'No redundant Today button');
  assert.ok(h.days.every(day => Boolean(day.props.accessibilityLabel)), 'Every day has a full readable date');
  assert.equal(h.focusChecks, 1, 'Focus checks whether the planning changed');
  assert.equal(h.refreshes, 0, 'Focus does not force a second initial read');
  h.press(addLabel('breakfast')); h.render();
  assert.ok(h.modal());
  h.close(); h.render();
  assert.equal(h.modal(), undefined);
  h.press(addLabel('snack')); h.render();
  h.modal()?.props.onClose?.(); h.render();
  assert.equal(h.modal(), undefined);
  assert.deepEqual(h.requests, []);
  assert.deepEqual(h.moves, []);
});

test('slow preference hydration does not hide an already loaded planning', () => {
  const h = harness([entry(1, 'lunch', 'Visible meal')]);
  h.setViewReady(false);
  assert.equal(h.cards.length, 7);
  assert.ok(h.contents.includes('Visible meal'));
});

test('background refresh and its error keep the agenda and selected day mounted', () => {
  const h = harness([entry(1, 'lunch', 'Visible meal')]);
  h.layoutDay(0, 0); h.layoutDay(1, 300); h.layoutAgenda(2000);
  h.press(fullDate('2026-10-20')); h.render();
  const previousScrolls = h.scrolls.length;
  h.setLoadingState(true, true);
  assert.equal(h.cards.length, 7);
  assert.ok(h.contents.includes('Visible meal'));
  assert.equal(h.agenda?.props.refreshControl?.props.refreshing, false);
  assert.equal(h.scrolls.length, previousScrolls);
  h.setLoadingState(false, true, 'Synthetic offline read');
  assert.equal(h.cards.length, 7);
  assert.ok(h.contents.includes('Visible meal'));
  assert.ok(h.contents.includes('Synthetic offline read'));
  assert.equal(h.days[1].props.accessibilityState?.selected, true);
  h.press('common.retry');
  assert.equal(h.refreshes, 1);
});

test('an initial failed read does not present an invented empty week', () => {
  const h = harness();
  h.setLoadingState(true, false);
  assert.equal(h.cards.length, 0);
  h.setLoadingState(false, false, 'Synthetic initial error');
  assert.equal(h.cards.length, 0);
  assert.ok(h.contents.includes('Synthetic initial error'));
});

test('recipe results add only after an explicit choice and retain the draft destination while a write is pending', async () => {
  const h = harness();
  const recipe: RecipeSummary = { id: 'synthetic-recipe', slug: 'synthetic-pasta', name: 'Synthetic pasta with a complete long title',
    userId: 'synthetic-user', groupId: 'synthetic-group', tags: [], recipeCategory: ['breakfast', 'lunch', 'dinner'].map(name => ({ name, slug: name })) };
  h.press(addLabel('lunch', '2026-10-20')); h.render();
  h.typeSearch('pasta'); h.runSearch(); h.render();
  assert.equal(h.searches[0].term, 'pasta');
  h.searches[0].resolve([recipe]); await drain(); h.render();
  assert.ok(h.contents.includes(recipe.name));
  assert.equal(h.requests.length, 0, 'Searching and rendering results never writes');
  assert.equal(h.actions('mealPlan.modeNote').length, 0);
  assert.equal(h.actions('mealPlan.randomDraw')[0].type, 'CardRow', 'The random draw is a row of the sheet card');
  assert.equal(h.actions('mealPlan.modeRandom').length, 0);
  assert.ok(h.actions(recipe.name)[0].props.recipe, 'Search results use the illustrated recipe card');
  h.press('mealPlan.followingWeek'); h.render();
  const choose = h.actions(recipe.name)[0].props.onPress!;
  choose(); choose(); h.render();
  assert.equal(h.requests.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests[0].data)), { date: '2026-10-20', entryType: 'lunch', recipeId: recipe.id });
  assert.equal(h.requests[0].preview?.recipe?.name, recipe.name, 'The chosen recipe is shown as pending at once');
  assert.equal(h.modal(), undefined, 'The chooser closes without waiting for Mealie');
  choose(); h.render();
  assert.equal(h.requests.length, 1, 'A late tap on the closed chooser cannot add again');
  h.requests[0].resolve(); await drain();
  choose(); h.render();
  assert.equal(h.requests.length, 1, 'A completed result callback cannot add again');
  assert.equal(h.notices.length, 0);
});

test('newer recipe searches win and cancelling discards delayed results without a write', async () => {
  const h = harness();
  const recipe: RecipeSummary = { id: 'synthetic-new', slug: 'synthetic-new', name: 'Current search result',
    userId: 'synthetic-user', groupId: 'synthetic-group', tags: [], recipeCategory: ['breakfast', 'lunch', 'dinner'].map(name => ({ name, slug: name })) };
  h.press(addLabel('dinner')); h.render();
  h.typeSearch('old'); h.runSearch();
  h.typeSearch('current'); h.runSearch();
  h.searches[1].resolve([recipe]); await drain(); h.render();
  h.searches[0].resolve([{ ...recipe, id: 'synthetic-old', name: 'Obsolete search result' }]); await drain(); h.render();
  assert.ok(h.contents.includes(recipe.name));
  assert.ok(!h.contents.includes('Obsolete search result'));
  h.typeSearch('delayed'); h.runSearch();
  h.close(); h.render();
  h.searches[2].resolve([{ ...recipe, id: 'synthetic-late', name: 'Closed draft result' }]); await drain(); h.render();
  assert.equal(h.modal(), undefined);
  h.press(addLabel('breakfast')); h.render();
  assert.ok(!h.contents.includes('Closed draft result'));
  assert.deepEqual(h.requests, []);
});

test('recipe search failure exposes an explicit retry that can recover without adding', async () => {
  const h = harness();
  h.press(addLabel('breakfast')); h.render();
  h.typeSearch('pasta'); h.runSearch();
  h.searches[0].reject(new Error('Synthetic search unavailable')); await drain(); h.render();
  assert.ok(h.contents.includes('Synthetic search unavailable'));
  assert.equal(h.searches.length, 1, 'Search errors do not retry automatically');
  h.press('common.retry'); h.runSearch();
  assert.equal(h.searches[1].term, 'pasta');
  h.searches[1].resolve([]); await drain(); h.render();
  assert.ok(h.contents.includes('mealPlan.noRecipesFound'));
  assert.ok(!h.contents.includes('Synthetic search unavailable'));
  h.close(); h.render();
  assert.deepEqual(h.requests, []);
});

test('multiple meal components and multiple snacks stay visible while course types have no meal sections', () => {
  const h = harness([
    entry(1, 'lunch', 'Main dish'), entry(2, 'lunch', 'Dessert in lunch'), entry(3, 'lunch', 'Drink in lunch'),
    entry(4, 'snack', 'Morning snack'), entry(5, 'snack', 'Afternoon snack'),
  ]);
  assert.ok(h.contents.includes('mealPlan.snacks'));
  for (const type of ['side', 'drink', 'dessert']) assert.ok(!h.contents.includes(`mealPlan.mealTypes.${type}`));
  for (const title of ['Main dish', 'Dessert in lunch', 'Drink in lunch', 'Morning snack', 'Afternoon snack']) assert.ok(h.contents.includes(title));
  assert.deepEqual(h.requests, []);
  assert.deepEqual(h.moves, []);
});

test('legacy sides, drinks and desserts remain visible and assignment requires an explicit destination', async () => {
  const legacy = [entry(1, 'side', 'Legacy side'), entry(2, 'drink', 'Legacy drink'), entry(3, 'dessert', 'Legacy dessert')];
  const h = harness(legacy);
  assert.ok(h.headings.includes('mealPlan.unassignedTitle'));
  assert.equal(h.actions('mealPlan.assign').length, 3);
  for (const item of legacy) assert.ok(h.contents.includes(item.title!));
  h.press('mealPlan.assign'); h.render();
  const chooser = h.notices[0];
  assert.equal(chooser.options?.presentation, 'menu');
  assert.deepEqual(Array.from(chooser.actions ?? [], action => action.text), ['breakfast', 'lunch', 'dinner', 'snack'].map(type => `mealPlan.mealTypes.${type}`).concat(['common.cancel']));
  chooser.actions?.find(action => action.style === 'cancel')?.onPress?.();
  assert.equal(h.moves.length, 0, 'Opening and cancelling never assigns');
  const assign = chooser.actions?.find(action => action.text === 'mealPlan.mealTypes.lunch');
  assign?.onPress?.(); assign?.onPress?.(); h.render();
  assert.equal(h.moves.length, 1, 'Repeated taps cannot move twice');
  assert.deepEqual(h.moves[0].entry, legacy[0]);
  assert.equal(h.moves[0].destination, 'lunch');
  assert.ok(h.actions('mealPlan.assign').every(action => action.props.disabled));
  h.moves[0].resolve(); await drain(); h.render();
  assert.equal(h.actions('mealPlan.assign').length, 2);
  assert.ok(h.contents.includes('Legacy side'));
  assert.deepEqual(h.requests, []);
  assert.deepEqual(h.removals, []);
});

test('explicit snack additions support repeated separate entries and prevent duplicate pending taps', async () => {
  const h = harness();
  for (const title of ['Morning snack', 'Afternoon snack']) {
    h.press(addLabel('snack')); h.render();
    await h.offerRecipe(title); h.render();
    h.submitOffered(); h.submitOffered(); h.render();
    const request = h.requests.at(-1)!;
    assert.equal(h.requests.length, title === 'Morning snack' ? 1 : 2);
    assert.deepEqual(JSON.parse(JSON.stringify(request.data)), { date: '2026-10-19', entryType: 'snack', recipeId: title });
    assert.equal(h.modal(), undefined, 'The chooser closes while the snack is confirmed');
    request.resolve(); await drain(); h.render();
  }
  assert.ok(h.contents.includes('mealPlan.snacks'));
  assert.ok(h.contents.includes('Morning snack'));
  assert.ok(h.contents.includes('Afternoon snack'));
});

test('a failed legacy assignment keeps the entry visible and unlocks an explicit retry', async () => {
  const h = harness([entry(1, 'dessert', 'Legacy cake')]);
  h.press('mealPlan.assign');
  const choose = h.notices[0].actions?.find(action => action.text === 'mealPlan.mealTypes.dinner');
  choose?.onPress?.(); h.render();
  h.moves[0].reject(new Error('Synthetic failed assignment')); await drain(); h.render();
  assert.equal(h.moves.length, 1);
  assert.ok(h.contents.includes('Legacy cake'));
  assert.equal(h.actions('mealPlan.assign').length, 1);
  assert.ok(!h.actions('mealPlan.assign')[0].props.disabled);
  assert.equal(h.notices.at(-1)?.message, 'Synthetic failed assignment');
  h.press('mealPlan.assign');
  h.notices.at(-1)?.actions?.find(action => action.text === 'mealPlan.mealTypes.dinner')?.onPress?.();
  assert.equal(h.moves.length, 2);
  h.moves[1].resolve(); await drain(); h.render();
  assert.equal(h.actions('mealPlan.assign').length, 0);
  assert.ok(h.contents.includes('Legacy cake'));
});

for (const result of ['success', 'failure'] as const) {
  test(`legacy assignment ${result} after unmount cannot update UI or show a stale alert`, async () => {
    const h = harness([entry(1, 'drink', 'Legacy juice')]);
    h.press('mealPlan.assign');
    h.notices[0].actions?.find(action => action.text === 'mealPlan.mealTypes.breakfast')?.onPress?.();
    h.unmount();
    if (result === 'success') h.moves[0].resolve(); else h.moves[0].reject(new Error('Late failed assignment'));
    await drain();
    assert.equal(h.updatesAfterUnmount, 0);
    assert.equal(h.notices.length, 1);
  });
}

test('a deferred assignment choice after unmount cannot write or update detached UI', async () => {
  const h = harness([entry(1, 'side', 'Legacy salad')]);
  h.press('mealPlan.assign');
  h.unmount();
  await h.notices[0].actions?.find(action => action.text === 'mealPlan.mealTypes.lunch')?.onPress?.();
  assert.equal(h.moves.length, 0);
  assert.equal(h.updatesAfterUnmount, 0);
});

test('failed explicit additions retain the draft and need an explicit retry', async () => {
  const h = harness();
  h.press(addLabel('dinner')); h.render();
  await h.offerRecipe('Dessert and water'); h.render();
  h.submitOffered(); h.render();
  assert.equal(h.modal(), undefined);
  h.requests[0].reject(new Error('Synthetic failed addition')); await drain(); h.render();
  assert.equal(h.requests.length, 1, 'A refusal is never retried automatically');
  const notice = h.notices.at(-1)!;
  assert.equal(notice.message, 'Synthetic failed addition');
  const retry = notice.actions?.find(action => action.text === 'common.retry');
  assert.ok(retry?.onPress, 'The refusal offers an explicit retry');
  assert.ok(notice.actions?.some(action => action.text === 'common.cancel' && action.style === 'cancel'));
  retry.onPress();
  assert.equal(h.requests.length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests[1].data)), { date: '2026-10-19', entryType: 'dinner', recipeId: 'Dessert and water' });
  assert.equal(h.requests[1].preview?.recipe?.name, 'Dessert and water', 'The retry shows the same pending meal');
  h.requests[1].resolve(); await drain(); h.render();
  assert.equal(h.notices.length, 1);
});

test('day chips focus cards while week navigation changes all seven calendar dates and their entries', async () => {
  const h = harness([entry(1, 'snack', 'Monday snack'), entry(2, 'lunch', 'Tuesday lunch', '2026-10-20'), entry(3, 'dinner', 'Next Tuesday dinner', '2026-10-27')]);
  assert.ok(h.contents.includes('Monday snack'));
  h.press(fullDate('2026-10-20')); h.render();
  assert.equal(h.days.filter(day => day.props.accessibilityState?.selected).length, 1);
  assert.equal(h.days[1].props.accessibilityState?.selected, true);
  assert.ok(h.contents.includes('Tuesday lunch'));
  assert.ok(h.contents.includes('Monday snack'), 'Other visible days keep their meals');
  assert.ok(h.contents.includes('mealPlan.snacks'));
  h.press('mealPlan.followingWeek'); h.render();
  assert.equal(h.weeks.at(-1), '2026-10-26');
  assert.ok(h.contents.includes('Next Tuesday dinner'));
  assert.ok(!h.contents.includes('Tuesday lunch'));
  h.press(addLabel('breakfast', '2026-10-27')); h.render();
  await h.offerRecipe('Next Tuesday breakfast'); h.render(); h.submitOffered();
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests[0].data)), { date: '2026-10-27', entryType: 'breakfast', recipeId: 'Next Tuesday breakfast' });
  h.requests[0].resolve(); await drain(); h.render();
  h.press('mealPlan.previousWeek'); h.render();
  assert.equal(h.weeks.at(-1), '2026-10-19');
  assert.ok(h.contents.includes('Tuesday lunch'));
  assert.ok(!h.contents.includes('Next Tuesday breakfast'));
});

for (const mode of ['expanded', 'compact'] as const) {
  test(`${mode} planning keeps every entry and only offers additions to available meals`, () => {
    const types = ['breakfast', 'lunch', 'dinner', 'snack', 'side', 'drink', 'dessert'] as const;
    const h = harness(types.map((type, index) => entry(index, type, `Synthetic ${type}`)), mode);
    assert.equal(h.cards.length, 7);
    for (const type of types) assert.ok(h.contents.includes(`Synthetic ${type}`));
    assert.equal(h.actions('mealPlan.assign').length, 3);
    for (const type of presentation.MEAL_DESTINATIONS) {
      assert.equal(h.actions(addLabel(type)).some(action => !action.props.disabled), type === 'snack', `Only snacks can repeat in ${mode}`);
    }
    assert.ok(!/premium|unlock|locked/i.test(h.contents.join(' ')));
    assert.equal(h.contents.filter(text => text === 'mealPlan.tapToAdd').length, mode === 'compact' ? 0 : 18);
    h.press(dayMenuLabel('2026-10-22'));
    assert.equal(h.notices.at(-1)?.title, fullDate('2026-10-22'));
    assert.equal(h.notices.at(-1)?.options?.presentation, 'menu');
    assert.deepEqual(Array.from(h.notices.at(-1)?.actions ?? [], action => action.text), [
      'mealPlan.addToMeal:mealPlan.mealTypes.breakfast', 'mealPlan.addToMeal:mealPlan.mealTypes.lunch',
      'mealPlan.addToMeal:mealPlan.mealTypes.dinner', 'mealPlan.addSnack', 'common.cancel',
    ]);
    h.notices.at(-1)?.actions?.find(action => action.style === 'cancel')?.onPress?.();
    assert.equal(h.requests.length, 0);
    assert.deepEqual(h.moves, []);
    assert.deepEqual(h.removals, []);
    assert.equal(h.modal(), undefined);
  });

  test(`${mode} day menu freezes the chosen day and meal until the explicit recipe submission`, async () => {
    const h = harness([], mode);
    h.press(dayMenuLabel('2026-10-22'));
    await h.notices[0].actions?.find(action => action.text === 'mealPlan.addToMeal:mealPlan.mealTypes.lunch')?.onPress?.();
    h.render();
    assert.equal(h.requests.length, 0);
    await h.offerRecipe('Dessert and drink with Thursday lunch'); h.render();
    h.press('mealPlan.followingWeek'); h.render();
    assert.equal(h.weeks.at(-1), '2026-10-26');
    h.submitOffered();
    assert.deepEqual(JSON.parse(JSON.stringify(h.requests[0].data)), {
      date: '2026-10-22', entryType: 'lunch', recipeId: 'Dessert and drink with Thursday lunch',
    });
    h.requests[0].resolve(); await drain(); h.render();
    assert.equal(h.modal(), undefined);
  });

  test(`${mode} recipe submission rejects repeated callbacks before and after a successful request`, async () => {
    const h = harness([], mode);
    h.press(addLabel('dinner')); h.render();
    await h.offerRecipe('Synthetic dinner'); h.render();
    const submit = h.offeredAction();
    submit?.(); submit?.();
    assert.equal(h.requests.length, 1);
    h.requests[0].resolve(); await drain();
    submit?.();
    assert.equal(h.requests.length, 1, 'A completed action cannot repeat before the closed modal renders');
    h.render();
    assert.equal(h.modal(), undefined);
  });

  test(`${mode} recipe links and remove confirmations preserve access without writing on open or cancel`, async () => {
    const item = { ...entry(1, 'lunch', 'Saved title'), recipe: { id: 'synthetic-recipe', slug: 'synthetic-pasta', name: 'Synthetic pasta', userId: 'synthetic-user', groupId: 'synthetic-group', tags: [], recipeCategory: ['breakfast', 'lunch', 'dinner'].map(name => ({ name, slug: name })) } };
    const h = harness([item], mode);
    assert.equal(h.thumbnails.length, 1);
    assert.equal(h.thumbnails[0].props.recipe?.id, item.recipe.id);
    assert.equal(h.thumbnails[0].props.compact, mode === 'compact');
    h.press('mealPlan.openRecipe:Synthetic pasta');
    assert.deepEqual(JSON.parse(JSON.stringify(h.navigations)), [{ route: 'Recipes', params: { screen: 'RecipeDetail', params: { slug: 'synthetic-pasta', name: 'Synthetic pasta', returnTo: 'MealPlan' } } }]);
    h.press('mealPlan.removeEntry:Synthetic pasta');
    assert.equal(h.notices.at(-1)?.title, 'mealPlan.removeFromPlanTitle');
    assert.deepEqual(h.removals, []);
    await h.notices.at(-1)?.actions?.find(action => action.style === 'cancel')?.onPress?.();
    assert.deepEqual(h.removals, []);
    assert.deepEqual(h.requests, []);
  });

  test(`${mode} returning from a recipe retains the selected day and scroll without forcing a refresh`, () => {
    const item = { ...entry(1, 'lunch', 'Saved title', '2026-10-21'), recipe: { id: 'synthetic-recipe', slug: 'synthetic-pasta', name: 'Synthetic pasta',
      userId: 'synthetic-user', groupId: 'synthetic-group', tags: [], recipeCategory: [] } };
    const h = harness([item], mode);
    for (let index = 0; index < 7; index++) h.layoutDay(index, index * 300);
    h.layoutAgenda(2400);
    h.scrollAgenda(675); h.render();
    assert.equal(h.days[2].props.accessibilityState?.selected, true);
    const agendaRef = h.agenda?.props.ref;
    const scrollsBefore = [...h.scrolls];
    const focusChecks = h.focusChecks;

    h.press('mealPlan.openRecipe:Synthetic pasta');
    h.blur();
    h.focus();
    assert.equal(h.refreshes, 0, 'Returning from a recipe only checks for changes');
    assert.equal(h.focusChecks, focusChecks + 1);
    assert.equal(h.days[2].props.accessibilityState?.selected, true);
    assert.equal(h.agenda?.props.ref, agendaRef, 'The existing agenda reference is retained');
    assert.deepEqual(h.scrolls, scrollsBefore, 'No selected-day jump replaces the user scroll position');
    assert.equal(h.cards.length, 7);
    assert.equal(h.thumbnails[0].props.recipe?.id, item.recipe.id);

    h.blur(); h.focus();
    assert.equal(h.refreshes, 0, 'Repeated unchanged returns remain free of forced reloads');
    assert.deepEqual(h.scrolls, scrollsBefore);
    assert.equal(h.actions('mealPlan.refresh').length, 0, 'The removed header refresh is no longer exposed');
    assert.equal(h.actions('mealPlan.weekRandomTitle').length, 1, 'Random planning has a single accessible header action');
  });
}

test('view button switches directly in both directions without a menu and retains the selected day and entries', async () => {
  const h = harness([entry(1, 'lunch', 'Tuesday pasta', '2026-10-20')]);
  const originalKeys = h.cards.map(card => card.key);
  h.press(fullDate('2026-10-20')); h.render();
  const toggle = h.actions('mealPlan.switchToCompact')[0].props.onPress!;
  toggle(); toggle(); h.render();
  assert.equal(h.viewRequests.length, 1);
  assert.equal(h.actions('mealPlan.switchToExpanded')[0].props.disabled, true);
  assert.equal(h.actions('mealPlan.switchToExpanded')[0].props.loading, undefined, 'No spinner replaces the view control');
  assert.deepEqual(h.notices, [], 'A single press starts saving without a menu or cancellation step');
  assert.equal(h.view, 'compact', 'The view changes before local storage responds');
  assert.deepEqual(h.cards.map(card => card.key), originalKeys, 'View changes retain card identities and mounted photos');
  h.layoutDay(1, 280); h.layoutAgenda(1600);
  assert.deepEqual(h.scrolls.findLast(scroll => scroll.surface === 'agenda')?.position, { y: 272, animated: false }, 'Scroll follows the compact layout before storage completes');
  h.viewRequests[0].resolve(); await drain(); h.render();
  assert.equal(h.view, 'compact');
  assert.equal(h.days[1].props.accessibilityState?.selected, true);
  assert.ok(h.contents.includes('Tuesday pasta'));
  assert.equal(h.contents.filter(text => text === 'mealPlan.tapToAdd').length, 0);
  h.press('mealPlan.switchToExpanded'); h.render();
  assert.equal(h.viewRequests[1].view, 'expanded');
  h.viewRequests[1].resolve(); await drain(); h.render();
  assert.equal(h.view, 'expanded');
  assert.equal(h.days[1].props.accessibilityState?.selected, true);
  assert.ok(h.contents.includes('Tuesday pasta'));
  assert.deepEqual(h.notices, []);
  assert.deepEqual(h.requests, []);
  assert.deepEqual(h.moves, []);
});

test('a failed view preference save keeps the detailed view and exposes the error before an explicit retry', async () => {
  const h = harness();
  h.press('mealPlan.switchToCompact');
  h.viewRequests[0].reject(new Error('Synthetic storage failure')); await drain(); h.render();
  assert.equal(h.view, 'expanded');
  assert.equal(h.notices.at(-1)?.message, 'Synthetic storage failure');
  h.press('mealPlan.switchToCompact');
  assert.equal(h.viewRequests.length, 2);
  h.viewRequests[1].resolve(); await drain(); h.render();
  assert.equal(h.view, 'compact');
});

test('direct view switching follows the latest day when navigating during a slow save', async () => {
  const h = harness();
  h.press('mealPlan.switchToCompact');
  h.press('mealPlan.followingWeek'); h.render();
  h.press(fullDate('2026-10-30')); h.render();
  h.layoutDay(4, 640); h.layoutAgenda(1800);
  const scrollsBeforeSave = h.scrolls.length;
  h.viewRequests[0].resolve(); await drain(); h.render();
  assert.equal(h.view, 'compact');
  assert.equal(h.days[4].props.accessibilityLabel, fullDate('2026-10-30'));
  assert.equal(h.days[4].props.accessibilityState?.selected, true);
  assert.deepEqual(h.scrolls.findLast(scroll => scroll.surface === 'agenda')?.position, { y: 632, animated: true });
  assert.equal(h.scrolls.length, scrollsBeforeSave, 'Saving the preference must not repeat or reset the user navigation');
  assert.deepEqual(h.notices, []);
  assert.deepEqual(h.requests, []);
});

for (const reducedMotion of [false, true]) {
  test(`date selection scrolls to the measured day with reduced motion ${reducedMotion}`, () => {
    const h = harness([], 'expanded', reducedMotion);
    h.layoutDay(0, 0);
    h.layoutDay(4, 640);
    h.layoutAgenda(1600);
    h.press(fullDate('2026-10-23')); h.render();
    assert.deepEqual(h.scrolls.findLast(scroll => scroll.surface === 'agenda'), { surface: 'agenda', position: { y: 632, animated: !reducedMotion } });
    assert.equal(h.days[4].props.accessibilityState?.selected, true);
    h.press('mealPlan.followingWeek'); h.render();
    assert.equal(h.weeks.at(-1), '2026-10-26');
    h.layoutDay(4, 720);
    h.layoutAgenda(1800);
    assert.deepEqual(h.scrolls.findLast(scroll => scroll.surface === 'agenda'), { surface: 'agenda', position: { y: 712, animated: false } });
    h.press('mealPlan.previousWeek'); h.render();
    h.press(fullDate('2026-10-19')); h.render(); h.layoutDay(0, 0); h.layoutAgenda(1600);
    assert.equal(h.weeks.at(-1), '2026-10-19');
    assert.equal(h.days[0].props.accessibilityState?.selected, true);
    assert.deepEqual(h.scrolls.findLast(scroll => scroll.surface === 'agenda'), { surface: 'agenda', position: { y: 0, animated: !reducedMotion } });
    assert.equal(h.refreshes, 0, 'Date navigation does not force a manual reload');
    assert.deepEqual(h.requests, []);
    assert.deepEqual(h.moves, []);
  });
}

for (const mode of ['expanded', 'compact'] as const) {
  test(`${mode} calendar shows the full week without a horizontal scroller`, () => {
    const h = harness([], mode);
    assert.equal(h.screenTitle, 'navigation.mealPlan');
    assert.equal(h.hasHorizontalScroll, false);
    assert.deepEqual(h.days.map(day => day.props.accessibilityLabel),
      Array.from({ length: 7 }, (_, index) => fullDate(`2026-10-${19 + index}`)));
    h.press(fullDate('2026-10-25')); h.render();
    assert.equal(h.days[6].props.accessibilityState?.selected, true);
    assert.deepEqual(h.requests, []);
  });
}

test('manual agenda scrolling follows the visible day while programmatic focus keeps its chosen date', () => {
  const h = harness();
  for (let index = 0; index < 7; index++) h.layoutDay(index, index * 300);
  h.scrollAgenda(610); h.render();
  assert.equal(h.days[2].props.accessibilityState?.selected, true);
  h.press(fullDate('2026-10-23')); h.render();
  h.scrollAgenda(300, false); h.render();
  assert.equal(h.days[4].props.accessibilityState?.selected, true, 'Animated scroll events cannot overwrite an explicit target');
});

for (const order of ['card-first', 'content-first'] as const) {
  test(`pending date focus waits for usable agenda measurements with ${order} ordering`, () => {
    const h = harness();
    h.press(fullDate('2026-10-23')); h.render();
    const start = h.scrolls.filter(scroll => scroll.surface === 'agenda').length;
    if (order === 'card-first') {
      h.layoutDay(4, 640);
      assert.equal(h.scrolls.filter(scroll => scroll.surface === 'agenda').length, start);
      h.layoutAgenda(600);
      assert.equal(h.scrolls.filter(scroll => scroll.surface === 'agenda').length, start, 'An incomplete content height cannot fulfill a far target');
      h.layoutAgenda(1800);
    } else {
      h.layoutAgenda(1800);
      assert.equal(h.scrolls.filter(scroll => scroll.surface === 'agenda').length, start);
      h.layoutDay(4, 640);
    }
    assert.deepEqual(h.scrolls.findLast(scroll => scroll.surface === 'agenda'), { surface: 'agenda', position: { y: 632, animated: true } });
    const completed = h.scrolls.filter(scroll => scroll.surface === 'agenda').length;
    h.layoutAgenda(1900);
    assert.equal(h.scrolls.filter(scroll => scroll.surface === 'agenda').length, completed, 'Later measurements do not replay a completed focus');
    h.layoutDay(4, 760);
    assert.deepEqual(h.scrolls.findLast(scroll => scroll.surface === 'agenda'), { surface: 'agenda', position: { y: 752, animated: false } },
      'Content loaded above (nutrition) keeps the chosen day in place without animation');
    const kept = h.scrolls.filter(scroll => scroll.surface === 'agenda').length;
    h.scrollAgenda(300); h.layoutDay(4, 900);
    assert.equal(h.scrolls.filter(scroll => scroll.surface === 'agenda').length, kept, 'After a manual scroll the day is no longer held in place');
  });
}

for (const result of ['success', 'failure'] as const) {
  test(`recipe ${result} after unmount cannot update UI or show a stale alert`, async () => {
    const h = harness();
    h.press(addLabel('breakfast')); h.render();
    await h.offerRecipe('Synthetic breakfast'); h.render();
    h.submitOffered();
    h.unmount();
    if (result === 'success') h.requests[0].resolve(); else h.requests[0].reject(new Error('Late failed note'));
    await drain();
    assert.equal(h.updatesAfterUnmount, 0);
    assert.deepEqual(h.notices, []);
  });

  test(`remove ${result} after unmount cannot update UI or show a stale alert`, async () => {
    const h = harness([entry(1, 'lunch', 'Synthetic pasta')]);
    h.press('mealPlan.removeEntry:Synthetic pasta');
    void h.notices[0].actions?.find(action => action.style === 'destructive')?.onPress?.();
    h.unmount();
    if (result === 'success') h.removeRequests[0].resolve(); else h.removeRequests[0].reject(new Error('Late failed remove'));
    await drain();
    assert.equal(h.updatesAfterUnmount, 0);
    assert.equal(h.notices.length, 1);
  });
}

test('deferred day-menu and destructive choices cannot write after unmount', async () => {
  const h = harness([entry(1, 'lunch', 'Synthetic pasta')]);
  h.press(dayMenuLabel('2026-10-22'));
  h.press('mealPlan.removeEntry:Synthetic pasta');
  h.unmount();
  await h.notices[0].actions?.find(action => action.text === 'mealPlan.addSnack')?.onPress?.();
  await h.notices[1].actions?.find(action => action.style === 'destructive')?.onPress?.();
  assert.deepEqual(h.removals, []);
  assert.deepEqual(h.requests, []);
  assert.equal(h.updatesAfterUnmount, 0);
});

test('remove confirmation guards pending and completed repeats and unlocks after a failed request', async () => {
  const h = harness([entry(1, 'lunch', 'Synthetic pasta')]);
  h.press('mealPlan.removeEntry:Synthetic pasta');
  const confirm = h.notices[0].actions?.find(action => action.style === 'destructive');
  void confirm?.onPress?.(); void confirm?.onPress?.(); h.render();
  assert.deepEqual(h.removals, [1]);
  assert.equal(h.actions('mealPlan.removeEntry:Synthetic pasta')[0].props.disabled, true);
  h.removeRequests[0].reject(new Error('Synthetic failed delete')); await drain(); h.render();
  assert.ok(h.contents.includes('Synthetic pasta'));
  assert.equal(h.notices.at(-1)?.message, 'Synthetic failed delete');
  h.press('mealPlan.removeEntry:Synthetic pasta');
  const retry = h.notices.at(-1)?.actions?.find(action => action.style === 'destructive');
  void retry?.onPress?.();
  assert.deepEqual(h.removals, [1, 1]);
  h.removeRequests[1].resolve(); await drain();
  void retry?.onPress?.();
  assert.deepEqual(h.removals, [1, 1], 'A completed confirmation cannot remove the same entry again');
  h.render();
  assert.ok(!h.contents.includes('Synthetic pasta'));
});

const randomFixture: RecipeSummary = { id: 'random-synthetic', slug: 'random-synthetic', name: 'Random synthetic recipe', userId: 'synthetic-user', groupId: 'synthetic-group', tags: [], recipeCategory: ['breakfast', 'lunch', 'dinner'].map(name => ({ name, slug: name })) };
for (const mode of ['expanded', 'compact'] as const) {
  test(`${mode} random planning previews and redraws without writing, explicit confirmation writes once to chosen meal`, async () => {
    const h = harness([], mode);
    h.press(addLabel('lunch', '2026-10-20')); h.render();
    assert.equal(h.randomRequests.length, 0);
    const draw = h.actions('mealPlan.randomDraw')[0].props.onPress!;
    draw(); draw(); h.render();
    assert.equal(h.randomRequests.length, 1, 'The header button draws at once and ignores a repeated tap');
    h.randomRequests[0].resolve(randomFixture); await drain(); h.render();
    assert.ok(h.contents.includes(randomFixture.name));
    assert.equal(h.requests.length, 0);
    h.press('mealPlan.randomAgain'); h.render();
    h.randomRequests[1].resolve({ ...randomFixture, id: 'second', name: 'Second random recipe' }); await drain(); h.render();
    assert.equal(h.requests.length, 0);
    const confirm = h.actions('mealPlan.randomConfirm')[0].props.onPress!;
    confirm(); confirm(); h.render();
    assert.equal(h.requests.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(h.requests[0].data)), { date: '2026-10-20', entryType: 'lunch', recipeId: 'second' });
    h.requests[0].resolve(); await drain(); h.render();
    assert.equal(h.modal(), undefined);
  });
}
test('random cancellation and switching modes ignore obsolete results; empty and failed draws can retry', async () => {
  const h = harness();
  h.press(addLabel('dinner')); h.render(); h.press('mealPlan.randomDraw'); h.render();
  h.close(); h.render();
  h.press(addLabel('breakfast')); h.render();
  h.randomRequests[0].resolve(randomFixture); await drain(); h.render();
  assert.ok(!h.contents.includes(randomFixture.name));
  h.press('mealPlan.randomDraw'); h.render();
  h.randomRequests[1].resolve(null); await drain(); h.render();
  assert.ok(h.notices.some(n => n.title.startsWith('mealPlan.noRecipesForMeal')));
  h.press('mealPlan.randomDraw'); h.render();
  h.randomRequests[2].reject(new Error('Synthetic failure')); await drain(); h.render();
  assert.ok(h.notices.some(n => n.message === 'Synthetic failure'));
  h.press('mealPlan.randomDraw'); h.render(); h.chooseMeal('lunch'); h.render();
  h.randomRequests[3].resolve(randomFixture); await drain(); h.render();
  assert.ok(!h.contents.includes(randomFixture.name));
  assert.equal(h.requests.length, 0);
});

test('opening breakfast immediately lists only categorized breakfasts and preserves the destination when adding', async () => {
  const h = harness();
  const oats = { ...randomFixture, id: 'oats', name: 'Synthetic oats', recipeCategory: [{ name: 'Petit Déjeuner', slug: 'petit-dejeuner' }] };
  const chili = { ...randomFixture, id: 'chili', name: 'Synthetic chili', recipeCategory: [{ name: 'Dinner', slug: 'dinner' }], tags: [{ name: 'Breakfast', slug: 'breakfast' }] };
  h.press(addLabel('breakfast')); h.render(); h.runSearch();
  assert.equal(h.searches[0].meal, 'breakfast'); assert.equal(h.searches[0].term, '');
  h.searches[0].resolve([oats, chili]); await drain(); h.render();
  assert.equal(h.actions(oats.name).length, 1); assert.equal(h.actions(chili.name).length, 0);
  assert.equal(h.requests.length, 0);
  h.press(oats.name);
  assert.equal(h.requests[0].data.entryType, 'breakfast'); assert.equal(h.requests[0].data.recipeId, 'oats');
  h.requests[0].resolve(); await drain();
});

test('a single breakfast draw requests that meal and refuses an incompatible result before confirmation', async () => {
  const h = harness();
  h.press(addLabel('breakfast')); h.render(); h.press('mealPlan.randomDraw'); h.render();
  assert.equal(h.randomRequests[0].meal, 'breakfast');
  h.randomRequests[0].resolve({ ...randomFixture, recipeCategory: [{ name: 'Dinner', slug: 'dinner' }] });
  await drain(); h.render();
  assert.equal(h.actions('mealPlan.randomConfirm').length, 0);
  assert.equal(h.requests.length, 0);
});


for (const view of ['expanded', 'compact'] as const) {
  test(`${view} occupied main meals hide Add and disable day-menu/assignment targets; snacks remain repeatable`, async () => {
    const h = harness([entry(1, 'lunch', 'Existing lunch'), entry(2, 'snack', 'Existing snack'), entry(3, 'side', 'Legacy side')], view);
    assert.equal(h.actions(addLabel('lunch')).length, 0);
    assert.ok(h.actions(addLabel('dinner')).length);
    assert.ok(h.actions(addLabel('snack')).length);
    h.press(dayMenuLabel('2026-10-19'));
    const lunch = h.notices.at(-1)?.actions?.find(action => action.text === 'mealPlan.addToMeal:mealPlan.mealTypes.lunch');
    assert.equal(lunch?.disabled, true);
    await lunch?.onPress?.(); h.render();
    assert.equal(h.modal(), undefined);
    h.press('mealPlan.assign');
    const assign = h.notices.at(-1)?.actions?.find(action => action.text === 'mealPlan.mealTypes.lunch');
    assert.equal(assign?.disabled, true);
    await assign?.onPress?.(); h.render();
    assert.equal(h.moves.length, 0);
    assert.equal(h.requests.length, 0);
  });
}

test('swiping the day strip pages to the next or previous week; a short drag stays put', () => {
  const h = harness();
  assert.equal(h.days[0].props.accessibilityLabel, fullDate('2026-10-19'));
  h.swipeWeek(-40);
  assert.equal(h.days[0].props.accessibilityLabel, fullDate('2026-10-19'), 'A short drag snaps back');
  h.swipeWeek(-180);
  assert.equal(h.days[0].props.accessibilityLabel, fullDate('2026-10-26'));
  h.swipeWeek(30, 900);
  assert.equal(h.days[0].props.accessibilityLabel, fullDate('2026-10-19'), 'A quick flick goes back a week');
  const reduced = harness([], 'expanded', true);
  reduced.swipeWeek(-200);
  assert.equal(reduced.days[0].props.accessibilityLabel, fullDate('2026-10-26'), 'Reduced motion still pages, without the slide');
});

test('a dish without a Mealie recipe is added by its typed name only after an explicit tap', async () => {
  const h = harness();
  h.press(addLabel('dinner', '2026-10-20')); h.render();
  assert.equal(h.actions('mealPlan.addFreeMeal:Knacki steak').length, 0, 'No free entry before typing');
  h.typeSearch('  Knacki steak '); h.runSearch(); h.render();
  h.searches.at(-1)!.resolve([]); await drain(); h.render();
  assert.ok(h.contents.includes('mealPlan.noRecipesFound'));
  assert.equal(h.requests.length, 0, 'Typing never writes');
  const add = h.actions('mealPlan.addFreeMeal:Knacki steak')[0].props.onPress!;
  add(); add(); h.render();
  assert.equal(h.requests.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests[0].data)), { date: '2026-10-20', entryType: 'dinner', title: 'Knacki steak' });
  h.requests[0].resolve(); await drain(); h.render();
  assert.equal(h.modal(), undefined);
});

test('the typed-dish row waits for the search and is not offered for an existing recipe name', async () => {
  const h = harness();
  h.press(addLabel('lunch', '2026-10-20')); h.render();
  h.typeSearch('Synthetic pasta'); h.render();
  assert.equal(h.actions('mealPlan.addFreeMeal:Synthetic pasta').length, 0, 'Hidden while results load');
  h.runSearch();
  h.searches.at(-1)!.resolve([{ id: 'pasta', slug: 'pasta', name: 'synthetic Pasta', userId: 'synthetic-user', groupId: 'synthetic-group', tags: [],
    recipeCategory: [{ name: 'lunch', slug: 'lunch' }] }]);
  await drain(); h.render();
  assert.equal(h.actions('mealPlan.addFreeMeal:Synthetic pasta').length, 0, 'The matching recipe is the choice, not a duplicate free entry');
  assert.equal(h.actions('synthetic Pasta').length, 1);
});

test('repeating a snack writes one entry per chosen day, one at a time, only after the explicit choice', async () => {
  const h = harness();
  h.press(addLabel('snack', '2026-10-20')); h.render();
  assert.ok(h.repeat, 'The repeat control is offered, closed and set to once by default');
  h.repeat!.props.onChange!({ frequency: 'days', weekdays: [2, 4], weeks: 2 }); h.render();
  assert.equal(h.requests.length, 0, 'Choosing a repeat never writes');
  h.typeSearch('Fruit'); h.runSearch(); h.render();
  h.searches.at(-1)!.resolve([]); await drain(); h.render();
  const add = h.actions('mealPlan.addFreeMeal:Fruit')[0].props.onPress!;
  add(); add();
  for (let index = 0; index < 4; index++) {
    await drain();
    assert.equal(h.requests.length, index + 1, 'Writes are sequential and a repeated tap adds nothing');
    h.requests[index].resolve();
  }
  await drain(); h.render();
  assert.deepEqual(h.requests.map(request => request.data.date), ['2026-10-20', '2026-10-22', '2026-10-27', '2026-10-29']);
  assert.ok(h.requests.every(request => request.data.entryType === 'snack' && request.data.title === 'Fruit'));
  assert.equal(h.modal(), undefined);
  assert.equal(h.notices.length, 0, 'A complete series needs no notice');
});

test('a repeated main meal keeps days already planned and says how many were kept', async () => {
  const h = harness([entry(7, 'dinner', 'Already planned', '2026-10-21')]);
  h.press(addLabel('dinner', '2026-10-20')); h.render();
  h.repeat!.props.onChange!({ frequency: 'daily', weekdays: [2], weeks: 1 }); h.render();
  h.typeSearch('Soup'); h.runSearch(); h.render();
  h.searches.at(-1)!.resolve([]); await drain(); h.render();
  void h.actions('mealPlan.addFreeMeal:Soup')[0].props.onPress!();
  for (let index = 0; index < 6; index++) { await drain(); h.requests[index].resolve(); }
  await drain(); h.render();
  assert.equal(h.requests.length, 6);
  assert.ok(!h.requests.some(request => request.data.date === '2026-10-21'), 'The planned dinner is kept');
  assert.equal(h.notices.at(-1)?.title, 'mealPlan.repeatPartialTitle');
});

test('a failure stops the series and reports what was written', async () => {
  const h = harness();
  h.press(addLabel('lunch', '2026-10-20')); h.render();
  h.repeat!.props.onChange!({ frequency: 'daily', weekdays: [2], weeks: 1 }); h.render();
  h.typeSearch('Salad'); h.runSearch(); h.render();
  h.searches.at(-1)!.resolve([]); await drain(); h.render();
  void h.actions('mealPlan.addFreeMeal:Salad')[0].props.onPress!();
  await drain(); h.requests[0].resolve();
  await drain(); h.requests[1].reject(new Error('Synthetic network failure'));
  await drain(); h.render();
  assert.equal(h.requests.length, 2);
  assert.equal(h.notices.at(-1)?.title, 'mealPlan.repeatPartialTitle');
  assert.ok(h.notices.at(-1)?.message?.includes('mealPlan.repeatAdded'), 'The written day is reported');
  assert.ok(h.notices.at(-1)?.message?.includes('mealPlan.repeatStopped'), 'The stop and its cause are reported');
});

test('expanded planning shows Mealie nutrition per dish and per day; compact planning neither shows nor reads it', async () => {
  const h = harness([entry(1, 'lunch', 'Tuesday pasta', '2026-10-20'), entry(2, 'dinner', 'Tuesday soup', '2026-10-20')]);
  assert.equal(h.nutritionReads.at(-1), true, 'The expanded view reads nutrition');
  const shown = h.nutritionNodes;
  assert.equal(shown.filter(node => node.type === 'PlanningEntryNutrition').length, 2);
  assert.equal(shown.filter(node => node.type === 'PlanningDayNutritionTotal').length, 7, 'Each day card owns its total; empty days render nothing');
  assert.equal(h.valueTexts.filter(value => value === 'nutrition:4').length, 2, 'Screen readers hear the values with each dish');
  assert.ok(h.labels.includes('Tuesday pasta'), 'The accessible name stays the dish name');
  h.press('mealPlan.switchToCompact'); h.viewRequests[0].resolve(); await drain(); h.render();
  assert.equal(h.view, 'compact');
  assert.equal(h.nutritionReads.at(-1), false, 'The compact view does not read recipes');
  assert.deepEqual(h.nutritionNodes, []);
  assert.deepEqual(h.requests, []);
  assert.deepEqual(h.moves, []);
});

test('adding a meal rebuilds only that day; the other cards and the selected week stay as they were', async () => {
  const h = harness([entry(1, 'lunch', 'Monday pasta', '2026-10-19')]);
  const before = h.cards;
  h.press(addLabel('dinner', '2026-10-20')); h.render();
  await h.offerRecipe('Tuesday soup'); h.submitOffered(); h.render();
  h.requests[0].resolve(); await drain(); h.render();
  const after = h.cards;
  assert.equal(after.length, 7);
  assert.equal(after[0], before[0], 'Monday is not rendered again');
  assert.notEqual(after[1], before[1], 'Tuesday shows its new dinner');
  assert.ok(h.contents.includes('Tuesday soup'));
  assert.ok(h.contents.includes('Monday pasta'));
  h.press('mealPlan.switchToCompact'); h.render();
  assert.notEqual(h.cards[0], after[0], 'Changing the view rebuilds every day');
});

test('the add sheet names the day, switches meal without writing and keeps occupied main meals out of reach', async () => {
  const h = harness([entry(1, 'lunch', 'Existing lunch')]);
  h.press(addLabel('dinner')); h.render();
  assert.match(String(h.modal()?.props.title), /^mealPlan\.addToDay:/);
  const tabs = (type: string) => h.nodes.find(node => node.type === 'Segmented')?.props.segments?.some(item => item.label === `mealPlan.mealTypes.${type}`);
  assert.ok(tabs('breakfast') && tabs('snack'));
  h.typeSearch('soup'); h.render(); h.runSearch();
  h.chooseMeal('breakfast'); h.render(); h.runSearch();
  const last = h.searches.at(-1)!;
  assert.equal(last.meal, 'breakfast');
  assert.equal(last.term, 'soup', 'The typed search follows the newly chosen meal');
  assert.throws(() => h.chooseMeal('lunch'), /Missing meal tab: lunch/, 'Lunch is already planned that day');
  assert.equal(h.requests.length, 0);
});
