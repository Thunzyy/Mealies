import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import type { RecipeFood, RecipeSuggestion, RecipeTool } from '../src/types';

interface Element {
  // Strings for host components, functions for the screen's own sections.
  type: string | ((props: Element['props']) => Element);
  props: {
    children?: Element | Element[] | string;
    label?: string;
    title?: string;
    accessibilityRole?: string;
    loading?: boolean;
    selected?: string[];
    kind?: string;
    name?: string;
    accessibilityLabel?: string;
    foods?: RecipeFood[];
    tools?: RecipeTool[];
    variant?: string;
    recipe?: RecipeSuggestion['recipe'];
    footer?: Element;
    onPress?: () => void;
    onToggle?: (id: string) => void;
    confirm?: { label: string; loading?: boolean; disabled?: boolean; onPress: () => void };
    onBack?: () => void;
    renderItem?: (item: { item: RecipeSuggestion }) => Element;
  };
}
type State = boolean | string | null | string[] | RecipeFood[] | RecipeTool[] | RecipeSuggestion[];
interface EffectSlot { deps: readonly unknown[]; cleanup?: () => void }
interface ScreenProps { visible: boolean; onClose: () => void; onOpenRecipe: (slug: string, name: string) => void }
interface TestModule { default: (props: ScreenProps) => Element }
const drain = () => new Promise<void>(resolve => setImmediate(resolve));
const sameDeps = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((item, index) => Object.is(item, b[index]));
const source = ts.transpileModule(readFileSync('src/components/RecipeSuggestionsSheet.tsx', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function harness(failedOptions = false) {
  const slots: unknown[] = [];
  const pendingEffects: Array<() => void> = [];
  const requests: Array<{ query: { foods: string[]; tools: string[] }; resolve: (items: RecipeSuggestion[]) => void; reject: (cause: Error) => void }> = [];
  const navigation: unknown[][] = [];
  let cursor = 0;
  let dirty = false;
  let tree: Element;
  // SAFETY: each hook position has a stable type and is initialized before reading.
  const slot = <T>(index: number): T => slots[index] as T;
  const react = {
    useState<T extends State>(initial: T | (() => T)) {
      const index = cursor++;
      // React's public state contract accepts lazy initializers and updaters.
      // eslint-disable-next-line anti-slop/no-runtime-typeof
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      return [slot<T>(index), (next: T | ((previous: T) => T)) => {
        // eslint-disable-next-line anti-slop/no-runtime-typeof
        const value = typeof next === 'function' ? next(slot<T>(index)) : next;
        if (!Object.is(value, slots[index])) { slots[index] = value; dirty = true; }
      }] as const;
    },
    useMemo<T>(factory: () => T, deps: readonly unknown[]) {
      const index = cursor++;
      const previous = slot<{ deps: readonly unknown[]; value: T } | undefined>(index);
      if (previous && sameDeps(previous.deps, deps)) return previous.value;
      const value = factory();
      slots[index] = { deps, value };
      return value;
    },
    useEffect(effect: () => void | (() => void), deps: readonly unknown[]) {
      const index = cursor++;
      const previous = slot<EffectSlot | undefined>(index);
      if (previous && sameDeps(previous.deps, deps)) return;
      const state: EffectSlot = { deps };
      slots[index] = state;
      pendingEffects.push(() => {
        previous?.cleanup?.();
        const cleanup = effect();
        if (cleanup) state.cleanup = cleanup;
      });
    },
  };
  const jsx = (type: string, props: Element['props']) => ({ type, props });
  const options = { foods: [{ id: 'food-a', name: 'Synthetic food' }], tools: [{ id: 'tool-a', name: 'Synthetic tool' }] };
  let optionsAttempts = 0;
  let optionsStatus = { loading: false, loaded: !failedOptions, error: failedOptions };
  const ensureLoaded = async () => {
    optionsAttempts++;
    if (failedOptions && optionsAttempts > 1) optionsStatus = { loading: true, loaded: false, error: false };
  };
  const dependencies = new Map<string, unknown>(Object.entries({
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    './DelayedSpinner': { __esModule: true, default: 'DelayedSpinner' },
    'react-native': { ActivityIndicator: 'ActivityIndicator', Text: 'Text', View: 'View', StyleSheet: { create: () => ({}) } },
    'react-i18next': { useTranslation: () => ({ t: (key: string, values?: { items?: string }) => values?.items ? `${key}: ${values.items}` : key }) },
    '../hooks/useRecipeFilterOptions': { useRecipeFilterOptions: () => ({ options, ...optionsStatus, ensureLoaded }) },
    '../lib/mealieApi': { api: { getRecipeSuggestions: (query: { foods: string[]; tools: string[] }) => new Promise<{ items: RecipeSuggestion[] }>((resolve, reject) => requests.push({ query, resolve: items => resolve({ items }), reject })) } },
    '../theme': { useTheme: () => ({ colors: {} }), useThemedStyles: () => ({}), layout: { sectionGap: 24 }, corners: { pill: 999 } },
    ...Object.fromEntries(['AppSheet', 'ActionButton', 'CataloguePhoto', 'RecipeCard'].map(name => [`./${name}`, { __esModule: true, default: name }])),
    './CatalogSearchSection': { CatalogSearchSection: 'CatalogSearchSection' },
    './norish/EmptyCard': { EmptyCard: 'EmptyCard' },
  }));
  const exports = {};
  vm.runInNewContext(source, { exports, Error, require: (name: string) => {
    assert.ok(dependencies.has(name), `Unexpected runtime dependency: ${name}`);
    return dependencies.get(name);
  } });
  // SAFETY: execute the actual screen with platform, hooks and network boundaries replaced.
  const module = exports as TestModule;
  const render = () => {
    let passes = 0;
    do {
      assert.ok(passes++ < 10, 'Screen must settle after effects');
      dirty = false; cursor = 0;
      tree = module.default({ visible: true, onClose: () => navigation.push(['close']), onOpenRecipe: (slug, name) => navigation.push(['open', slug, name]) });
      while (pendingEffects.length) pendingEffects.shift()!();
    } while (dirty);
  };
  const nodes = (node = tree): Element[] => {
    const children = Array.isArray(node.props.children) ? node.props.children.flat(Infinity) : [node.props.children];
    return [node, ...children.filter((child): child is Element => Boolean(child && Object.hasOwn(Object(child), 'props'))).flatMap(child => nodes(child))];
  };
  const press = (label: string) => {
    // SAFETY: the header confirm only needs label and onPress to be pressed like a button.
    const element = [{ props: tree.props.confirm ?? {} } as Element, ...nodes()].find(node => node.props.label === label);
    assert.ok(element?.props.onPress, `Missing action: ${label}`);
    element.props.onPress(); render();
  };
  render();
  return { requests, navigation, render, press, nodes,
    recoverOptions: () => { optionsStatus = { loading: false, loaded: true, error: false }; render(); },
    failOptions: () => { optionsStatus = { loading: false, loaded: false, error: true }; render(); },
    optionsAttempts: () => optionsAttempts,
    ready: async () => { await drain(); render(); },
    sheet: () => tree,
    picker: (kind: string) => nodes().find(node => node.type === 'CatalogSearchSection' && node.props.label === (kind === 'food' ? 'suggestions.ingredientsLabel' : 'suggestions.toolsLabel')),
    selectFood: () => { nodes().find(node => node.type === 'CatalogSearchSection' && node.props.label === 'suggestions.ingredientsLabel')!.props.onToggle!('food-a'); render(); },
    selectTool: () => { nodes().find(node => node.type === 'CatalogSearchSection' && node.props.label === 'suggestions.toolsLabel')!.props.onToggle!('tool-a'); render(); },
  };
}

test('suggestion option failures expose retry instead of empty pickers and preserve local choices through recovery', async () => {
  const h = harness(true); await h.ready();
  assert.ok(h.nodes().some(node => node.props.children === 'filterModal.loadError'));
  assert.equal(h.picker('food'), undefined);
  h.press('common.retry');
  assert.equal(h.optionsAttempts(), 2);
  assert.ok(h.nodes().some(node => node.type === 'DelayedSpinner'));
  assert.equal(h.requests.length, 0);
  h.recoverOptions(); h.selectFood(); h.failOptions(); h.press('common.retry'); h.recoverOptions();
  assert.deepEqual(JSON.parse(JSON.stringify(h.picker('food')?.props.selected)), ['food-a']);
  assert.equal(h.requests.length, 0, 'An option retry never submits a suggestions search');
});

test('a failed suggestions search shows an error, retries the same choices, and distinguishes successful empty results', async () => {
  const h = harness(); await h.ready();
  h.selectFood(); h.selectTool(); h.press('suggestions.findWithCount');
  assert.equal(h.requests.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests[0].query)), { foods: ['food-a'], tools: ['tool-a'] });
  h.requests[0].reject(new Error('Synthetic request failure')); await h.ready();
  assert.equal(h.nodes().filter(node => node.props.accessibilityRole === 'alert').length, 1);
  assert.ok(!h.nodes().some(node => node.props.title === 'suggestions.emptyResultsTitle'));
  h.press('common.retry');
  assert.equal(h.requests.length, 2);
  assert.equal(h.nodes().find(node => node.props.label === 'common.retry')?.props.loading, true);
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests[1].query)), { foods: ['food-a'], tools: ['tool-a'] });
  h.requests[1].resolve([]); await h.ready();
  assert.equal(h.nodes().filter(node => node.props.accessibilityRole === 'alert').length, 0);
  assert.ok(h.nodes().some(node => node.props.title === 'suggestions.emptyResultsTitle'));
});

test('suggestions use the shared photo card and retain both complete and missing-item context', async () => {
  const h = harness(); await h.ready(); h.selectFood(); h.press('suggestions.findWithCount');
  const recipe = { id: 'recipe-a', userId: 'synthetic-user', groupId: 'synthetic-group', name: 'Synthetic recipe', slug: 'synthetic-recipe', image: 'synthetic-image', tags: [], recipeCategory: [] };
  const complete = { recipe, missingFoods: [], missingTools: [] };
  h.requests[0].resolve([complete]); await h.ready();
  const card = h.nodes().find(node => node.type === 'RecipeCard')!;
  assert.equal(card.type, 'RecipeCard');
  assert.equal(card.props.variant, 'expanded');
  assert.equal(card.props.recipe, recipe);
  // The footer is the screen's own section: render it with the same mocked hooks.
  const footer = (element: Element) => {
    assert.equal(Object.prototype.toString.call(element.type), '[object Function]');
    // SAFETY: asserted to be a function component just above.
    return h.nodes((element.type as (props: Element['props']) => Element)(element.props));
  };
  assert.ok(footer(card.props.footer!).some(node => node.props.children === 'suggestions.haveEverything'));
  card.props.onPress?.();
  assert.deepEqual(JSON.parse(JSON.stringify(h.navigation)), [['close'], ['open', recipe.slug, recipe.name]], 'A recipe closes the sheet and opens');
  // SAFETY: the same MissingItems component, given what a recipe still needs.
  const missingFooter = { ...card.props.footer!, props: { foods: [{ name: 'Synthetic missing food' }], tools: [{ name: 'Synthetic missing tool', slug: 'synthetic-missing-tool' }] } } as Element;
  const missingNodes = footer(missingFooter);
  assert.ok(missingNodes.some(node => node.props.accessibilityLabel === 'suggestions.missingLabel: Synthetic missing food, Synthetic missing tool'));
  assert.ok(missingNodes.some(node => node.type === 'CataloguePhoto' && node.props.kind === 'food' && node.props.name === 'Synthetic missing food'));
  assert.ok(missingNodes.some(node => node.type === 'CataloguePhoto' && node.props.kind === 'tool' && node.props.name === 'Synthetic missing tool'));
});

test('What can I make: Find is the header confirm, Back returns to the same choices, Mealie is only read', async () => {
  const h = harness(); await h.ready();
  assert.equal(h.sheet().props.confirm?.disabled, true, 'Find waits for a choice');
  h.selectFood(); h.selectTool();
  assert.equal(h.sheet().props.confirm?.label, 'suggestions.findWithCount');
  h.press('suggestions.findWithCount');
  assert.equal(h.sheet().props.confirm?.loading, true);
  h.requests[0].resolve([]); await h.ready();
  assert.equal(h.sheet().props.confirm, undefined, 'The results step has no Find');
  assert.ok(h.sheet().props.onBack, 'Back returns to the choices');
  h.sheet().props.onBack!(); h.render();
  assert.deepEqual(JSON.parse(JSON.stringify(h.picker('food')?.props.selected)), ['food-a']);
  assert.deepEqual(JSON.parse(JSON.stringify(h.picker('tool')?.props.selected)), ['tool-a']);
});
