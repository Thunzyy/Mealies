import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

interface Item { id?: string; name: string }
interface Element {
  type: string;
  props: {
    children?: Element | Element[] | string;
    label?: string;
    value?: string;
    accessibilityLabel?: string;
    accessibilityRole?: string;
    loading?: boolean;
    onPress?: () => void;
    onChangeText?: (query: string) => void;
    onRequestClose?: () => void;
  };
}
interface Props {
  visible: boolean; title: string; initialQuery: string;
  search: (query: string) => Promise<Item[]>;
  create: (name: string) => Promise<Item>;
  onSelect: (item: Item, wasCreated: boolean) => void;
  onClose: () => void;
}
interface TestModule { default: (props: Props) => Element }
interface EffectSlot { deps: readonly unknown[]; cleanup?: () => void }
type State = string | number | boolean | null | Item[];
const drain = () => new Promise<void>(resolve => setImmediate(resolve));
const sameDeps = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((item, index) => Object.is(item, b[index]));
const source = ts.transpileModule(readFileSync('src/components/FoodOrUnitPicker.tsx', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function harness() {
  const slots: unknown[] = [];
  const effects: Array<() => void> = [];
  const timers = new Map<number, () => Promise<void>>();
  const searches: Array<{ query: string; resolve: (items: Item[]) => void; reject: (cause: Error) => void }> = [];
  const creations: Array<{ name: string; resolve: (item: Item) => void; reject: (cause: Error) => void }> = [];
  const selections: Array<{ item: Item; wasCreated: boolean }> = [];
  let cursor = 0, timerId = 0, closes = 0;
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
    useRef<T>(initial: T) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slot<{ current: T }>(index);
    },
    useEffect(effect: () => void | (() => void), deps: readonly unknown[]) {
      const index = cursor++;
      const previous = slot<EffectSlot | undefined>(index);
      if (previous && sameDeps(previous.deps, deps)) return;
      const state: EffectSlot = { deps };
      slots[index] = state;
      effects.push(() => { previous?.cleanup?.(); const cleanup = effect(); if (cleanup) state.cleanup = cleanup; });
    },
  };
  const jsx = (type: string, props: Element['props']) => ({ type, props });
  const dependencies = new Map<string, unknown>(Object.entries({
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    './DelayedSpinner': { __esModule: true, default: 'DelayedSpinner' },
    'react-native': { ActivityIndicator: 'ActivityIndicator', KeyboardAvoidingView: 'KeyboardAvoidingView', ScrollView: 'ScrollView', Text: 'Text', View: 'View', StyleSheet: { create: () => ({}) } },
    'react-i18next': { useTranslation: () => ({ t: (key: string, values?: { name?: string }) => values?.name ? `${key}: ${values.name}` : key }) },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) },
    '../theme': { layout: { screenInset: 20 }, useTheme: () => ({ colors: {} }), useThemedStyles: () => ({}) },
    ...Object.fromEntries(['AppModal', 'ScreenHeading', 'SearchField', 'ActionButton', 'CloseButton', 'SafeKeyboardAvoidingView'].map(name => [`./${name}`, { __esModule: true, default: name }])),
  }));
  const exports = {};
  vm.runInNewContext(source, { exports, Error,
    setTimeout: (callback: () => Promise<void>) => { timers.set(++timerId, callback); return timerId; },
    clearTimeout: (id: number) => timers.delete(id),
    require: (name: string) => { assert.ok(dependencies.has(name), `Unexpected runtime dependency: ${name}`); return dependencies.get(name); },
  });
  // SAFETY: execute the actual component with platform, clock and network boundaries replaced.
  const module = exports as TestModule;
  let props: Props = {
    visible: true, title: 'Synthetic picker', initialQuery: '  Synthetic food  ',
    search: query => new Promise((resolve, reject) => searches.push({ query, resolve, reject })),
    create: name => new Promise((resolve, reject) => creations.push({ name, resolve, reject })),
    onSelect: (item, wasCreated) => selections.push({ item, wasCreated }), onClose: () => { closes++; },
  };
  const render = (next?: Partial<Props>) => {
    props = { ...props, ...next };
    let passes = 0;
    do {
      assert.ok(passes++ < 10, 'Picker must settle after effects');
      dirty = false; cursor = 0; tree = module.default(props);
      while (effects.length) effects.shift()!();
    } while (dirty);
  };
  const nodes = (node = tree): Element[] => {
    const children = Array.isArray(node.props.children) ? node.props.children.flat(Infinity) : [node.props.children];
    return [node, ...children.filter((child): child is Element => Boolean(child && Object.hasOwn(Object(child), 'props'))).flatMap(child => nodes(child))];
  };
  const press = (label: string) => {
    const node = nodes().find(node => node.props.label === label || node.props.accessibilityLabel === label);
    assert.ok(node?.props.onPress, `Missing action: ${label}`); node.props.onPress(); render();
  };
  render();
  return { searches, creations, selections, render, nodes, press,
    runSearch: () => { const callbacks = [...timers.values()]; timers.clear(); callbacks.forEach(callback => { void callback(); }); render(); },
    settle: async () => { await drain(); render(); },
    changeQuery: (query: string) => { nodes().find(node => node.type === 'SearchField')!.props.onChangeText!(query); render(); },
    get query() { return nodes().find(node => node.type === 'SearchField')?.props.value; },
    get closes() { return closes; },
    close: () => tree.props.onRequestClose?.(),
  };
}

test('a failed lookup shows an error and an explicit retry preserves the query without creating', async () => {
  const h = harness(); h.runSearch();
  h.searches[0].reject(new Error('Synthetic lookup failure')); await h.settle();
  assert.equal(h.query, '  Synthetic food  ');
  assert.ok(h.nodes().some(node => node.props.children === 'common.searchUnavailable'));
  assert.ok(!h.nodes().some(node => node.props.children === 'common.noMatchesCreateNew'));
  assert.equal(h.searches.length, 1, 'Failure does not retry automatically');
  h.press('common.searchOrTypeNew: common.retry'); h.runSearch();
  assert.equal(h.searches[1].query, '  Synthetic food  ');
  h.searches[1].resolve([]); await h.settle();
  assert.ok(h.nodes().some(node => node.props.children === 'common.noMatchesCreateNew'));
  assert.ok(!h.nodes().some(node => node.props.children === 'common.searchUnavailable'));
  assert.equal(h.creations.length, 0); assert.equal(h.selections.length, 0);
});

test('a failed creation keeps its draft and retries only on explicit action', async () => {
  const h = harness(); h.runSearch(); h.searches[0].resolve([]); await h.settle();
  h.press('common.createOption: Synthetic food');
  h.press('common.createOption: Synthetic food');
  assert.equal(h.creations.length, 1, 'An in-flight creation cannot be sent twice');
  h.creations[0].reject(new Error('Synthetic create failure')); await h.settle();
  assert.equal(h.query, '  Synthetic food  ');
  assert.ok(h.nodes().some(node => node.props.children === 'common.actionFailed'));
  assert.equal(h.creations.length, 1); assert.equal(h.selections.length, 0);
  h.press('common.createOption: Synthetic food: common.retry');
  assert.equal(h.creations[1].name, 'Synthetic food');
  h.creations[1].resolve({ id: 'synthetic-food-id', name: 'Synthetic food' }); await h.settle();
  assert.deepEqual(JSON.parse(JSON.stringify(h.selections)), [{ item: { id: 'synthetic-food-id', name: 'Synthetic food' }, wasCreated: true }]);
  assert.ok(!h.nodes().some(node => node.props.children === 'common.actionFailed'));
});

test('a stale rejected lookup cannot replace the current choices or trigger creation, and cancel still closes', async () => {
  const h = harness(); h.runSearch(); h.changeQuery('Later food'); h.runSearch();
  h.searches[1].resolve([{ id: 'later-food', name: 'Later food' }]); await h.settle();
  h.searches[0].reject(new Error('Stale failure')); await h.settle();
  assert.ok(!h.nodes().some(node => node.props.children === 'common.searchUnavailable'));
  assert.ok(h.nodes().some(node => node.props.label === 'Later food'));
  assert.equal(h.creations.length, 0);
  h.close(); assert.equal(h.closes, 1);
});

test('a creation failure for an abandoned name does not replace the newer draft', async () => {
  const h = harness(); h.runSearch(); h.searches[0].resolve([]); await h.settle();
  h.press('common.createOption: Synthetic food'); h.changeQuery('Different draft');
  h.creations[0].reject(new Error('Earlier name failed')); await h.settle();
  assert.equal(h.query, 'Different draft');
  assert.ok(!h.nodes().some(node => node.props.children === 'common.actionFailed'));
  assert.equal(h.creations.length, 1); assert.equal(h.selections.length, 0);
});
