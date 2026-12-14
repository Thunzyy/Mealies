import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

interface Element {
  type: string;
  props: {
    children?: Element | Element[];
    visible?: boolean;
    animationType?: string;
    onDismiss?: () => void;
    onRequestClose?: () => void;
  };
}
interface Props {
  page?: boolean;
  visible?: boolean;
  animationType?: 'none' | 'fade' | 'slide';
  onDismiss?: () => void;
  onRequestClose?: () => void;
  children?: Element;
}
interface EffectSlot { deps: readonly unknown[]; cleanup?: () => void }
interface AlertSnapshot { host: string; alert: { id: number } | null }
interface ModalModule { default: (props: Props) => Element }
const source = ts.transpileModule(readFileSync('src/components/AppModal.tsx', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function harness(platform: 'android' | 'ios', reduced = false) {
  const slots: unknown[] = [];
  let cursor = 0;
  let registrations = 0;
  let releases = 0;
  let reducedMotion = reduced;
  let snapshot: AlertSnapshot = { host: '', alert: null };
  const dismissals: number[] = [];
  const effects = new Set<EffectSlot>();
  const pendingEffects: Array<() => void> = [];
  // SAFETY: each hook position has a stable type and is initialized before reading.
  const slot = <T>(index: number): T => slots[index] as T;
  const react = {
    useId: () => 'modal-host',
    useContext: () => 0,
    useRef<T>(initial: T) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slot<{ current: T }>(index);
    },
    useLayoutEffect(callback: () => void | (() => void), deps: readonly unknown[]) {
      const index = cursor++;
      const previous = slot<EffectSlot | undefined>(index);
      if (previous && previous.deps.length === deps.length && deps.every((value, i) => Object.is(value, previous.deps[i]))) return;
      const current = { deps };
      slots[index] = current;
      effects.add(current);
      pendingEffects.push(() => {
        previous?.cleanup?.();
        if (previous) effects.delete(previous);
        const cleanup = callback();
        if (cleanup) Object.assign(current, { cleanup });
      });
    },
  };
  const jsx = (type: string, props: Element['props']) => ({ type, props });
  const dependencies = new Map<string, unknown>(Object.entries({
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Modal: 'NativeModal', View: 'View', Platform: { OS: platform }, StyleSheet: { create: () => ({}) } },
    'react-native-gesture-handler': { GestureHandlerRootView: 'GestureRoot' },
    'react-native-safe-area-context': { SafeAreaProvider: 'NativeWindowSafeArea' },
    '../hooks/useReducedMotion': { useReducedMotion: () => reducedMotion },
    '../lib/appAlert': { alertController: {
      registerHost: () => { registrations++; return () => { releases++; }; },
      dismiss: (id: number) => { dismissals.push(id); },
    } },
    './PageEntrance': { __esModule: true, default: 'PageEntrance' },
    './AppAlertProvider': {
      AlertHostDepth: { Provider: 'AlertDepth' }, AppAlertSurface: 'AlertSurface', useAppAlertSnapshot: () => snapshot,
    },
  }));
  const exports = {};
  vm.runInNewContext(source, { exports, require: (name: string) => {
    assert.ok(dependencies.has(name), `Unexpected dependency: ${name}`);
    return dependencies.get(name);
  } });
  // SAFETY: the real component module is evaluated with platform and alert boundaries replaced.
  const module = exports as ModalModule;
  const render = (props: Props = {}) => {
    cursor = 0;
    const tree = module.default(props);
    while (pendingEffects.length) pendingEffects.shift()!();
    return tree;
  };
  return {
    render, dismissals,
    get registrations() { return registrations; }, get releases() { return releases; },
    setReducedMotion(value: boolean) { reducedMotion = value; },
    setAlert(id: number | null) { snapshot = { host: 'modal-host', alert: id === null ? null : { id } }; },
    unmount() { effects.forEach(effect => effect.cleanup?.()); },
  };
}

function nodes(node: Element): Element[] {
  const children = Array.isArray(node.props.children) ? node.props.children : [node.props.children];
  return [node, ...children.filter((child): child is Element => Boolean(child && Object.hasOwn(child, 'props'))).flatMap(nodes)];
}

test('native slide and fade stay immediate in both motion settings without remounting the alert host', () => {
  const h = harness('android');
  assert.equal(h.render({ animationType: 'slide' }).props.animationType, 'none');
  assert.equal(h.render({ animationType: 'fade' }).props.animationType, 'none');
  h.setReducedMotion(true);
  assert.equal(h.render({ animationType: 'slide' }).props.animationType, 'none');
  assert.equal(h.render({ animationType: 'fade' }).props.animationType, 'none');
  h.setReducedMotion(false);
  assert.equal(h.render({ animationType: 'fade' }).props.animationType, 'none');
  assert.equal(h.registrations, 1);
  assert.equal(h.releases, 0);
  h.unmount();
  assert.equal(h.releases, 1);
});

test('Android Back first dismisses the active notice and otherwise reaches the caller', () => {
  const h = harness('android');
  let closes = 0;
  const props = { onRequestClose: () => { closes++; } };
  h.render(props).props.onRequestClose?.();
  assert.equal(closes, 1);
  h.setAlert(42);
  h.render(props).props.onRequestClose?.();
  assert.deepEqual(h.dismissals, [42]);
  assert.equal(closes, 1);
});

test('iOS transfers its host only after native dismissal and preserves the caller callback', () => {
  const h = harness('ios');
  let dismisses = 0;
  h.render({ visible: true });
  const closing = h.render({ visible: false, onDismiss: () => { dismisses++; } });
  assert.equal(h.releases, 0);
  closing.props.onDismiss?.();
  assert.equal(h.releases, 1);
  assert.equal(dismisses, 1);
  h.unmount();
  assert.equal(h.releases, 1);
});

test('Android releases synchronously and native window safe areas contain both content and notices', () => {
  const h = harness('android');
  h.setAlert(7);
  const tree = h.render({ children: { type: 'CallerContent', props: {} } });
  const nativeArea = nodes(tree).find(node => node.type === 'NativeWindowSafeArea');
  assert.ok(nativeArea);
  assert.ok(nodes(nativeArea).some(node => node.type === 'CallerContent'));
  assert.ok(nodes(nativeArea).some(node => node.type === 'AlertSurface'));
  h.render({ visible: false });
  assert.equal(h.releases, 1);
});

test('only full-page modal content slides, leaving notices and anchored popovers in place', () => {
  const h = harness('android');
  assert.equal(nodes(h.render()).some(node => node.type === 'PageEntrance'), false);
  h.setAlert(7);
  const tree = h.render({ page: true, children: { type: 'PageContent', props: {} } });
  const entrance = nodes(tree).find(node => node.type === 'PageEntrance');
  assert.ok(entrance);
  assert.ok(nodes(entrance).some(node => node.type === 'PageContent'));
  assert.ok(!nodes(entrance).some(node => node.type === 'AlertSurface'));
  assert.equal(h.registrations, 1);
  h.unmount();
});
