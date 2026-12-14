import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as presentation from '../src/lib/shoppingPresentation';
import { ShoppingCollaborationError } from '../src/lib/shoppingCollaboration';
import type { ShoppingListItem } from '../src/types';

type Child = Element | string | number | boolean | null | undefined | Child[];
interface Element { type: string; props: {
  children?: Child; actions?: Child; confirm?: Element['props']; label?: string; icon?: string; value?: string; disabled?: boolean; busy?: boolean;
  onPress?: () => void; onClose?: () => void; onChangeText?: (value: string) => void;
  onDecrement?: () => void; onIncrement?: () => void; canDecrement?: boolean;
} }
interface Props { item: ShoppingListItem; disabled?: boolean; onClose: () => void; onApply: (quantity?: number) => Promise<void> }
interface DialogModule { default?: (props: Props) => Element }
const source = ts.transpileModule(readFileSync('src/components/ShoppingQuantityDialog.tsx', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const drain = () => new Promise<void>(resolve => setImmediate(resolve));

function harness(quantity: number | undefined = 2) {
  let cursor = 0, closed = 0;
  const notices: string[][] = [];
  const state: unknown[] = [];
  const cleanups: Array<() => void> = [];
  const writes: Array<number | undefined> = [];
  let complete: () => void = () => {};
  let fail: (error: Error) => void = () => {};
  let tree: Element;
  // SAFETY: the component's stable hook order initializes a slot before reading it.
  const slot = <T>(index: number) => state[index] as T;
  const react = {
    useState<T>(initial: T) {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [slot<T>(index), (next: T | ((value: T) => T)) => {
        // SAFETY: a function argument is the stepper's updater, called with the slot's current value.
        // eslint-disable-next-line anti-slop/no-runtime-typeof
        state[index] = typeof next === 'function' ? (next as (value: T) => T)(slot<T>(index)) : next;
      }];
    },
    useRef<T>(initial: T) {
      const index = cursor++;
      if (!(index in state)) state[index] = { current: initial };
      return slot<{ current: T }>(index);
    },
    useEffect(callback: () => void | (() => void)) {
      const index = cursor++;
      if (index in state) return;
      state[index] = true;
      const cleanup = callback();
      if (cleanup) cleanups.push(cleanup);
    },
  };
  const jsx = (type: string, props: Element['props']) => ({ type, props });
  const dependencies = new Map<string, unknown>(Object.entries({
    react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { StyleSheet: { create: () => ({}) }, Text: 'Text' },
    'react-i18next': { useTranslation: () => ({ t: (key: string) => key }) },
    '../theme': { useThemedStyles: () => ({}) },
    '../lib/shoppingPresentation': presentation,
    '../lib/shoppingCollaboration': { ShoppingCollaborationError },
    '../lib/appAlert': { AppAlert: { alert: (...args: string[]) => { notices.push(args); } } },
    ...Object.fromEntries(['AppSheet', 'ActionButton'].map(name => [`./${name}`, { __esModule: true, default: name }])),
    './norish/SectionLabel': { SectionLabel: 'SectionLabel' },
    './norish/SheetNote': { SheetNote: 'SheetNote' },
    './norish/Stepper': { Stepper: 'Stepper', StepperInput: 'StepperInput' },
  }));
  const exports: DialogModule = {};
  vm.runInNewContext(source, { exports, Error,
    require: (id: string) => { assert.ok(dependencies.has(id), `Unexpected import: ${id}`); return dependencies.get(id); },
  });
  const item: ShoppingListItem = { id: 'synthetic-item', shoppingListId: 'synthetic-list', checked: false, position: 0,
    quantity, note: 'Synthetic item', unit: { name: 'kilogramme', abbreviation: 'kg' } };
  const props: Props = {
    item, onClose: () => { closed++; },
    onApply: async value => { writes.push(value); await new Promise<void>((resolve, reject) => { complete = resolve; fail = reject; }); },
  };
  const render = () => { cursor = 0; tree = exports.default!(props); };
  const nodes = (child: Child): Element[] => {
    if (Array.isArray(child)) return child.flatMap(nodes);
    // The sheet's header confirm is a plain object: it shows here as a `confirm` element.
    // eslint-disable-next-line anti-slop/no-runtime-typeof -- JSX children can be primitive values.
    return child && typeof child === 'object' ? [child, ...nodes(child.props.children), ...nodes(child.props.actions),
      ...(child.props.confirm ? [{ type: 'confirm', props: child.props.confirm }] : [])] : [];
  };
  render();
  return {
    item, writes, notices, render,
    get closed() { return closed; },
    get dialog() { return tree; },
    headerAction: () => { const confirm = tree.props.confirm; assert.ok(confirm); return { type: 'confirm', props: confirm }; },
    field: () => { const field = nodes(tree).find(node => node.type === 'StepperInput'); assert.ok(field); return field; },
    stepper: () => { const stepper = nodes(tree).find(node => node.type === 'Stepper'); assert.ok(stepper); return stepper; },
    action: (label: string) => { const action = nodes(tree).find(node => (node.type === 'ActionButton' || node.type === 'confirm') && node.props.label === label); assert.ok(action, label); return action; },
    input(value: string) { this.field().props.onChangeText?.(value); render(); },
    async finish(error?: Error) { if (error) fail(error); else complete(); await drain(); render(); },
    unmount: () => cleanups.forEach(cleanup => cleanup()),
    hasText: (text: string) => nodes(tree).some(node => (node.type === 'Text' || node.type === 'SheetNote') && node.props.children === text),
  };
}

test('quantity draft opens, clears and cancels without any server write or item mutation', () => {
  const h = harness();
  assert.equal(h.field().props.value, '2');
  h.action('shopping.clearQuantity').props.onPress?.(); h.render();
  assert.equal(h.field().props.value, '');
  assert.equal(h.action('common.apply').props.disabled, false);
  h.dialog.props.onClose?.();
  assert.equal(h.closed, 1); assert.deepEqual(h.writes, []); assert.equal(h.item.quantity, 2);
});

test('the stepper − / + only change the draft and go down to no quantity, never zero', () => {
  const h = harness();
  h.stepper().props.onIncrement?.(); h.render();
  assert.equal(h.field().props.value, '3');
  h.input('1,5'); h.stepper().props.onDecrement?.(); h.render();
  assert.equal(h.field().props.value, '0,5');
  h.stepper().props.onDecrement?.(); h.render();
  assert.equal(h.field().props.value, '');
  assert.equal(h.stepper().props.canDecrement, false);
  assert.deepEqual(h.writes, []);
});

test('zero opens empty and an explicit apply submits an absent quantity', async () => {
  const h = harness(0);
  assert.equal(h.field().props.value, '');
  h.action('common.apply').props.onPress?.();
  assert.deepEqual(h.writes, [undefined]);
  await h.finish(); assert.equal(h.closed, 1);
});

test('decimal comma saves once before rerender, blocking cancellation until completion', async () => {
  const h = harness(); h.input('1,25');
  const apply = h.action('common.apply').props.onPress;
  apply?.(); apply?.(); h.dialog.props.onClose?.();
  assert.deepEqual(h.writes, [1.25]); assert.equal(h.closed, 0);
  h.render(); assert.equal(h.dialog.props.busy, true);
  await h.finish(); assert.equal(h.closed, 1);
});

test('invalid quantities disable submission and the handler itself refuses them', () => {
  const h = harness();
  for (const value of ['-1', '0', '2kg', '1,2.3']) {
    h.input(value);
    assert.equal(h.action('common.apply').props.disabled, true);
    h.action('common.apply').props.onPress?.();
  }
  assert.deepEqual(h.writes, []);
});

test('failed quantity update preserves the draft and allows cancellation without automatic retry', async () => {
  const h = harness(); h.input('3.5'); h.action('common.apply').props.onPress?.();
  await h.finish(new ShoppingCollaborationError('conflict'));
  assert.equal(h.field().props.value, '3.5');
  assert.ok(h.hasText('shopping.collaborationError_conflict'));
  assert.deepEqual(h.writes, [3.5]); assert.equal(h.closed, 0);
  h.dialog.props.onClose?.(); assert.equal(h.closed, 1);
});

test('completion after leaving the editor does not close a subsequent screen', async () => {
  const h = harness(); h.input('4'); h.action('common.apply').props.onPress?.();
  h.unmount(); await h.finish(); assert.equal(h.closed, 0);
});

test('a sheet dragged away during a write closes once it settles, a failure reported in an alert', async () => {
  const h = harness(); h.input('5'); h.action('common.apply').props.onPress?.();
  h.dialog.props.onClose?.();
  assert.equal(h.closed, 0, 'The write is never abandoned halfway');
  await h.finish(new ShoppingCollaborationError('conflict'));
  assert.equal(h.closed, 1);
  assert.deepEqual(h.notices, [['common.error', 'shopping.collaborationError_conflict']]);
  assert.deepEqual(h.writes, [5]);
});

test('Apply is the header confirm and carries no icon', () => {
  const h = harness();
  assert.equal(h.dialog.type, 'AppSheet');
  assert.equal(h.dialog.props.actions, undefined);
  assert.equal(h.headerAction().props.label, 'common.apply');
  assert.equal(Object.hasOwn(h.headerAction().props, 'icon'), false);
});
