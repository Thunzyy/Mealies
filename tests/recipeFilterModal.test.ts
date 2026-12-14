import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NUTRITION_FILTERS, nutritionFilterCount } from '../src/lib/recipeNutritionFilter';
import vm from 'node:vm';
import ts from 'typescript';
import type { RecipeFilters } from '../src/hooks/useRecipes';
import { nextSort, type RecipeSort } from '../src/lib/recipeSort';
import type { FilterOptionSets } from '../src/hooks/useRecipeFilterOptions';

interface Element { type: string | (() => Element); props: { children?: unknown; label?: string; selected?: string[]; onChangeText?: (text: string) => void; onToggle?: (value: string) => void; onPress?: () => void; onClose?: () => void; onChange?: (value: string | number) => void; options?: { value: string; name: string; values?: string[] }[]; search?: boolean; kind?: string; title?: string; icon?: string; active?: boolean; accessibilityLabel?: string } }
interface EffectSlot { deps: readonly unknown[]; cleanup?: () => void }
interface Props { visible: boolean; loading: boolean; loaded: boolean; error: boolean; options: FilterOptionSets; filters: RecipeFilters; onApply: (value: RecipeFilters, sort: RecipeSort, favorites: boolean) => void; onClose: () => void; onRetry: () => void;
  sort: RecipeSort; favoritesOnly: boolean; }
interface TestModule { default: (props: Props) => Element }
const empty: RecipeFilters = { tags: [], categories: [], tools: [], foods: [] };
const emptyOptions: FilterOptionSets = { tags: [], categories: [], tools: [], foods: [] };
const source = ts.transpileModule(readFileSync('src/components/RecipeFilterModal.tsx', 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const sameDeps = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

function harness() {
  const slots: unknown[] = [];
  const effects: Array<() => void> = [];
  const applied: RecipeFilters[] = [];
  let cursor = 0; let dirty = false; let retries = 0; let closes = 0; let tree: Element;
  // SAFETY: the modal has stable hook positions, initialized before access.
  const slot = <T>(index: number): T => slots[index] as T;
  const react = {
    useState<T>(initial: T) {
      const index = cursor++; if (!(index in slots)) slots[index] = initial;
      return [slot<T>(index), (next: T | ((value: T) => T)) => {
        // SAFETY: the modal's state values are never functions, so a function is an updater.
        // eslint-disable-next-line anti-slop/no-runtime-typeof
        const value = typeof next === 'function' ? (next as (value: T) => T)(slot<T>(index)) : next;
        if (!Object.is(value, slots[index])) { slots[index] = value; dirty = true; }
      }] as const;
    },
    // Recomputed each render: memoization does not change what the modal renders.
    useMemo<T>(factory: () => T) { return factory(); },
    useRef<T>(initial: T) { return { current: initial }; },
    useEffect(effect: () => void | (() => void), deps: readonly unknown[]) {
      const index = cursor++; const previous = slot<EffectSlot | undefined>(index);
      if (previous && sameDeps(previous.deps, deps)) return;
      const state: EffectSlot = { deps }; slots[index] = state;
      effects.push(() => { previous?.cleanup?.(); const cleanup = effect(); if (cleanup) state.cleanup = cleanup; });
    },
  };
  const jsx = (type: Element['type'], props: Element['props']) => ({ type, props });
  const dependencies = new Map<string, unknown>(Object.entries({
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    './DelayedSpinner': { __esModule: true, default: 'DelayedSpinner' },
    'react-native': { ActivityIndicator: 'ActivityIndicator', TextInput: 'TextInput', Text: 'Text', View: 'View', TouchableOpacity: 'TouchableOpacity', StyleSheet: { create: () => ({}) } },
    '../lib/recipeSort': { nextSort, DEFAULT_SORT: { key: 'name', direction: 'asc' }, SORT_OPTIONS: [{ key: 'name', defaultDirection: 'asc' }, { key: 'created', defaultDirection: 'desc' }] },
    'react-i18next': { useTranslation: () => ({ t: (key: string) => key }) },
    '../theme': { useTheme: () => ({ colors: {} }), useThemedStyles: () => ({}), typography: { size: {} } },
    '../hooks/useRecipes': { EMPTY_FILTERS: empty, activeFilterTotal: (f: RecipeFilters) => f.tags.length + f.categories.length + f.tools.length + f.foods.length
      + [f.maxTotalMinutes, f.maxPrepMinutes, f.maxCookMinutes, f.minRating].filter(Boolean).length + nutritionFilterCount(f) },
    '../lib/categoryLabel': { categoryLabel: (name: string) => name, categoryMealIcon: () => undefined },
    '../lib/timeEstimate': { getTimeBuckets: () => [{ value: 15, label: '15 min' }, { value: 60, label: '1 h' }] },
    '../lib/recipeNutritionFilter': { NUTRITION_FILTERS },
    ...Object.fromEntries(['AppIcon', 'AppSheet', 'ActionButton', 'SearchField'].map(name => [`./${name}`, { __esModule: true, default: name }])),
    './norish/Section': { Section: 'Section' }, './norish/EmptyCard': { EmptyCard: 'EmptyCard' }, './norish/Segmented': { Segmented: 'Segmented' },
    './norish/Card': { Card: 'Card', CardRow: 'CardRow' },
    './norish/StarRating': { StarRating: 'StarRating' },
    './CatalogSearchSection': { CatalogSearchSection: 'CatalogSearchSection' },
    './norish/ToggleChip': { ChipRow: 'ChipRow', ToggleChip: 'ToggleChip' },
  }));
  const exports = {};
  vm.runInNewContext(source, { exports, require: (name: string) => { assert.ok(dependencies.has(name), name); return dependencies.get(name); } });
  // SAFETY: the compiled module exports the real modal component.
  const module = exports as TestModule;
  let props: Props = { visible: true, loading: false, loaded: false, error: true, options: emptyOptions,
    filters: { ...empty, categories: ['existing-category'], maxPrepMinutes: 30 },
    sort: { key: 'name', direction: 'asc' }, favoritesOnly: false,
    onApply: value => applied.push(value), onClose: () => { closes++; }, onRetry: () => { retries++; } };
  const render = (next: Partial<Props> = {}) => {
    props = { ...props, ...next };
    do {
      cursor = 0; dirty = false; tree = module.default(props);
      while (effects.length) effects.shift()!();
    } while (dirty);
  };
  const nodes = (node = tree): Element[] => {
    // The sheet's header holds Apply / Clear all outside the scrolling children.
    // SAFETY: actions is an optional JSX prop rendered by AppSheet; children are filtered below.
    // SAFETY: confirm is AppSheet's optional header item; it is read here as the button it draws.
    const { actions, confirm } = node.props as { actions?: unknown; confirm?: Props };
    const children = [node.props.children, actions, confirm ? { type: 'HeaderConfirm', props: confirm } : null].flat(Infinity);
    // SAFETY: rendered JSX elements have a props field from this factory.
    const elements = children.filter(child => child && Object.hasOwn(Object(child), 'props')) as Element[];
    return [node, ...elements.flatMap(child => nodes(child))];
  };
  const action = (label: string) => { const node = nodes().find(item => item.props.label === label); assert.ok(node); return node; };
  render();
  return { render, nodes, action, applied, retries: () => retries, closes: () => closes, hasText: (value: string) => nodes().some(node => node.props.children === value || node.props.title === value) };
}

test('filter option failures and retries retain the draft and never apply it until explicit submission', () => {
  const h = harness(); assert.equal(h.hasText('filterModal.loadError'), true); assert.equal(h.hasText('filterModal.emptyOptions'), false);
  h.action('filterModal.categories').props.onToggle!('second-category'); h.render();
  h.action('common.retry').props.onPress!(); h.render({ loading: true, error: false });
  assert.equal(h.retries(), 1); assert.equal(h.applied.length, 0);
  h.render({ loading: false, loaded: true });
  assert.deepEqual(Array.from(h.action('filterModal.categories').props.selected!), ['existing-category', 'second-category']);
  h.action('common.applyWithCount').props.onPress!();
  assert.deepEqual(Array.from(h.applied[0].categories), ['existing-category', 'second-category']);
  assert.equal(h.applied[0].maxPrepMinutes, 30);
});

test('cancel/reopen keeps accepted filters and a loading or failed read never claims a genuinely empty result', () => {
  const h = harness(); h.action('filterModal.categories').props.onToggle!('discarded-category'); h.render();
  h.nodes()[0].props.onClose!(); assert.equal(h.applied.length, 0);
  h.render({ visible: false, loading: true, error: false }); h.render({ visible: true });
  assert.deepEqual(Array.from(h.action('filterModal.categories').props.selected!), ['existing-category']);
  assert.equal(h.hasText('filterModal.emptyOptions'), false);
  h.render({ loading: false, loaded: true }); assert.equal(h.hasText('filterModal.emptyOptions'), true);
  assert.equal(h.applied.length, 0); assert.equal(h.closes(), 1);
});

test('foods are searched as the shopping add sheet does and keep distinct server IDs until the recipe filter is applied', () => {
  const h = harness();
  h.render({ error: false, loaded: true, options: { ...emptyOptions, foods: [
    { id: 'food-a', name: 'Flour' }, { id: 'food-b', name: 'Flour' }, { name: 'Unstructured' },
  ] } });
  const foods = h.action('filterModal.foods');
  assert.equal(foods.type, 'CatalogSearchSection', 'a search over photo rows, as when adding to a shopping list');
  assert.equal(foods.props.kind, 'food');
  assert.deepEqual(Array.from(foods.props.options ?? [], option => option.value), ['food-a', 'food-b']);
  foods.props.onToggle!('food-b'); h.render();
  assert.equal(h.applied.length, 0);
  h.action('common.applyWithCount').props.onPress!();
  assert.deepEqual(Array.from(h.applied[0].foods), ['food-b']);
});

test("Norish's sections apply together: sort with its direction, tag mode, favorites, rating, ready in and utensils", () => {
  const h = harness();
  const sorts: RecipeSort[] = []; const favorites: boolean[] = [];
  h.render({ error: false, loaded: true,
    onApply: (value, sort, only) => { h.applied.push(value); sorts.push(sort); favorites.push(only); },
    options: { ...emptyOptions, tools: [{ id: 'tool-a', name: 'Whisk', slug: 'whisk' }],
      tags: [{ id: 't1', name: 'Quick', slug: 'quick' }, { id: 't2', name: 'Light', slug: 'light' }] } });
  const chip = (label: string) => { const node = h.nodes().find(item => item.type === 'ToggleChip' && item.props.label === label); assert.ok(node, label); return node; };
  assert.equal(chip('recipes.sort.name.label').props.icon, 'arrow-up', 'the chosen sort shows its direction');
  assert.equal(chip('recipes.sort.created.label').props.icon, undefined);
  chip('recipes.sort.name.label').props.onPress!(); h.render();
  assert.equal(chip('recipes.sort.name.label').props.icon, 'arrow-down', 'the chosen sort again reverses it');
  chip('recipes.sort.created.label').props.onPress!(); h.render();
  assert.equal(chip('recipes.sort.created.label').props.icon, 'arrow-down', 'another sort starts in its natural direction');
  const mode = h.nodes().find(item => item.type === 'Segmented');
  assert.ok(mode?.props.onChange); mode.props.onChange('any');
  chip('recipes.favorites').props.onPress!();
  const stars = h.nodes().find(item => item.type === 'StarRating');
  assert.ok(stars?.props.onChange); stars.props.onChange(4); h.render();
  chip('≤ time.short60').props.onPress!();
  h.action('filterModal.tools').props.onToggle!('whisk'); h.render();
  assert.equal(h.applied.length, 0, 'nothing applies before Apply');
  h.action('common.applyWithCount').props.onPress!();
  const [applied] = h.applied;
  assert.equal(applied.matchAnyTag, true);
  assert.equal(applied.minRating, 4);
  assert.equal(applied.maxTotalMinutes, 60);
  assert.deepEqual(Array.from(applied.tools), ['whisk']);
  assert.equal(applied.maxPrepMinutes, 30, 'a limit set elsewhere stays');
  assert.deepEqual(JSON.parse(JSON.stringify(sorts)), [{ key: 'created', direction: 'desc' }]);
  assert.deepEqual(favorites, [true]);
});

test('tags keep their real server names and slugs and select one by one', () => {
  const h = harness();
  h.render({ error: false, loaded: true, options: { ...emptyOptions, tags: [
    { id: 'tag-1', name: 'Healthy', slug: 'healthy' },
    { id: 'tag-2', name: 'healthy', slug: 'healthy-1' },
    { id: 'tag-3', name: 'Lunch', slug: 'lunch' },
  ] } });
  const section = () => {
    const node = h.nodes().find(item => item.props.label === 'filterModal.tags');
    assert.ok(node?.props.options && node.props.selected && node.props.onToggle);
    return { options: node.props.options, search: node.props.search, selected: node.props.selected, onToggle: node.props.onToggle };
  };
  assert.deepEqual(section().options.map(({ value, name, values }) => ({ value, name, values })), [
    { value: 'healthy', name: 'Healthy (healthy)', values: undefined },
    { value: 'healthy-1', name: 'healthy (healthy-1)', values: undefined },
    { value: 'lunch', name: 'Lunch', values: undefined },
  ]);
  assert.equal(section().search, true);
  section().onToggle('healthy'); h.render();
  section().onToggle('lunch'); h.render();
  assert.deepEqual(Array.from(section().selected), ['healthy', 'lunch'], 'a look-alike tag is never selected with it');
  section().onToggle('lunch'); h.render();
  assert.equal(h.applied.length, 0, 'choosing tags writes nothing until Apply');
  h.action('common.applyWithCount').props.onPress!();
  assert.deepEqual(Array.from(h.applied[0].tags), ['healthy']);
  assert.deepEqual(Array.from(h.applied[0].categories), ['existing-category']);
});

test("the filters are built as Norish's: nutrition grouped before foods and tools", () => {
  const modal = readFileSync('src/components/RecipeFilterModal.tsx', 'utf8');
  const order = ["title={t('filterModal.sort')}", "title={t('filterModal.mode')}", "'filterModal.favoritesRating'", "title={t('filterModal.readyIn')}",
    "label={t('filterModal.categories')}", "label={t('filterModal.tags')}", 'NUTRITION_FILTERS.map', "label={t('filterModal.foods')}", "label={t('filterModal.tools')}"];
  const positions = order.map(marker => modal.indexOf(marker));
  assert.ok(positions.every(position => position > 0), 'every section is present');
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, 'sections keep this order');
  assert.doesNotMatch(modal, /Collapsible|CatalogPhotoPicker|ChoiceRow|DropdownMenu|measureInWindow/, 'nothing folds or floats');
  assert.doesNotMatch(modal, /filterModal\.(cookTime|prepTime)/, 'Ready in is the one time control');
  assert.match(modal, /icon=\{active \? \(draftSort\.direction === 'asc' \? 'arrow-up' : 'arrow-down'\) : undefined\}/);
  assert.match(modal, /<StarRating value=\{rating\}/);
});

test('nutrition combines presets and custom limits only on Apply, preserving zero and allowing clearing', () => {
  const h = harness();
  const type = (text: string) => {
    const field = h.nodes().find(item => item.type === 'TextInput');
    assert.ok(field?.props.onChangeText);
    field.props.onChangeText(text);
    h.render();
  };
  h.action('recipeDetail.nutrCalories').props.onPress!(); h.render();
  h.action('500').props.onPress!(); h.render();
  assert.equal(h.action('500').props.active, true);
  type('475');
  assert.equal(h.action('500').props.active, false);
  h.action('recipeDetail.nutrProtein').props.onPress!(); h.render();
  h.action('30').props.onPress!(); h.render();
  h.action('recipeDetail.nutrCarbs').props.onPress!(); h.render();
  type('20'); type('');
  h.action('recipeDetail.nutrFat').props.onPress!(); h.render();
  type('0'); type('-1');
  assert.equal(h.applied.length, 0);
  h.action('common.applyWithCount').props.onPress!();
  const result = h.applied[0];
  assert.deepEqual([result.maxCalories, result.minProtein, result.maxCarbs, result.maxFat], [475, 30, undefined, 0]);
});
