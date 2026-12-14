import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import type * as MealPlanViewHook from '../src/hooks/useMealPlanView';

const drain = () => new Promise<void>(resolve => setImmediate(resolve));
type Deps = readonly unknown[];
interface EffectSlot { deps: Deps; cleanup?: () => void }
const sameDeps = (a: Deps, b: Deps) => a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

function localStorage(saved: string | null = null) {
  const reads: Array<{ key: string; resolve: (value: string | null) => void; reject: (error: Error) => void }> = [];
  const writes: Array<{ key: string; value: string; resolve: () => void; reject: (error: Error) => void }> = [];
  return {
    reads, writes,
    get saved() { return saved; },
    getItem(key: string) {
      return new Promise<string | null>((resolve, reject) => reads.push({ key, resolve, reject }));
    },
    setItem(key: string, value: string) {
      return new Promise<void>((resolve, reject) => writes.push({ key, value,
        resolve: () => { saved = value; resolve(); }, reject,
      }));
    },
  };
}

function harness(storage = localStorage()) {
  const slots: unknown[] = [];
  const effects: EffectSlot[] = [];
  const pendingEffects: Array<() => void> = [];
  let cursor = 0;
  let unmounted = false;
  let updatesAfterUnmount = 0;
  function slot<T>(index: number): T {
    // SAFETY: stable React hook order initializes each indexed slot before reading it.
    return slots[index] as T;
  }
  const react = {
    useState<T>(initial: T) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [slot<T>(index), (next: T) => {
        if (unmounted) updatesAfterUnmount++;
        slots[index] = next;
      }] as const;
    },
    useRef<T>(initial: T) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slot<{ current: T }>(index);
    },
    useCallback<T>(value: T, deps: Deps) {
      const index = cursor++;
      const previous = slot<{ value: T; deps: Deps } | undefined>(index);
      if (!previous || !sameDeps(previous.deps, deps)) slots[index] = { value, deps };
      return slot<{ value: T }>(index).value;
    },
    useEffect(effect: () => void | (() => void), deps: Deps) {
      const index = cursor++;
      const previous = slot<EffectSlot | undefined>(index);
      if (previous && sameDeps(previous.deps, deps)) return;
      const state: EffectSlot = { deps };
      slots[index] = state;
      effects.push(state);
      pendingEffects.push(() => {
        previous?.cleanup?.();
        const cleanup = effect();
        if (cleanup) state.cleanup = cleanup;
      });
    },
  };
  const dependencies = new Map(Object.entries({
    react, '@react-native-async-storage/async-storage': storage,
  }));
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync('src/hooks/useMealPlanView.ts', 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText, { exports, require: (id: string) => {
    if (!dependencies.has(id)) throw new Error(`Unexpected dependency: ${id}`);
    return dependencies.get(id);
  } });
  // SAFETY: evaluate the actual source module with its declared exported hook contract.
  const hook = exports as typeof MealPlanViewHook;
  return {
    storage,
    render() {
      cursor = 0;
      const value = hook.useMealPlanView();
      while (pendingEffects.length) pendingEffects.shift()!();
      return value;
    },
    unmount() { unmounted = true; effects.forEach(effect => effect.cleanup?.()); },
    get updatesAfterUnmount() { return updatesAfterUnmount; },
  };
}

test('planning initially uses detailed view and restores the saved compact preference once', async () => {
  const h = harness();
  const first = h.render();
  assert.equal(first.view, 'expanded');
  assert.equal(first.ready, false);
  assert.equal(first.saving, false);
  assert.equal(h.storage.reads[0].key, 'meal-plan-view');
  h.storage.reads[0].resolve('compact'); await drain();
  assert.equal(h.render().view, 'compact');
  assert.equal(h.render().ready, true);
  assert.equal(h.storage.reads.length, 1);
  assert.equal(h.storage.writes.length, 0);
});

for (const saved of [null, 'grid', 'unexpected', 'expanded']) {
  test(`missing or unsupported planning view ${String(saved)} keeps the detailed default`, async () => {
    const h = harness(); h.render();
    h.storage.reads[0].resolve(saved); await drain();
    assert.equal(h.render().view, 'expanded');
    assert.equal(h.render().ready, true);
    assert.equal(h.storage.writes.length, 0);
  });
}

test('unavailable local storage still finishes loading and permits a later save', async () => {
  const h = harness(); h.render();
  h.storage.reads[0].reject(new Error('Synthetic read failure')); await drain();
  const state = h.render();
  assert.equal(state.ready, true);
  assert.equal(state.view, 'expanded');
  const saving = state.setView('compact');
  h.storage.writes[0].resolve(); await saving;
  assert.equal(h.render().view, 'compact');
});

test('changing view is immediate while persistence is pending and survives reopening the screen', async () => {
  const storage = localStorage();
  const firstScreen = harness(storage); firstScreen.render();
  storage.reads[0].resolve(null); await drain();
  const saving = firstScreen.render().setView('compact');
  assert.equal(firstScreen.render().view, 'compact');
  assert.equal(firstScreen.render().saving, true);
  assert.equal(storage.saved, null);
  assert.equal(storage.writes[0].key, 'meal-plan-view');
  storage.writes[0].resolve(); await saving;
  assert.equal(firstScreen.render().view, 'compact');
  assert.equal(firstScreen.render().saving, false);
  firstScreen.unmount();

  const reopened = harness(storage); reopened.render();
  storage.reads[1].resolve(storage.saved); await drain();
  assert.equal(reopened.render().view, 'compact');
  assert.equal(reopened.render().ready, true);
});

test('failed writes reject to the presenter, restore the previous view and release the save lock', async () => {
  const h = harness(localStorage('compact')); h.render();
  h.storage.reads[0].resolve('compact'); await drain();
  const saving = h.render().setView('expanded');
  assert.equal(h.render().view, 'expanded', 'The selected view is rendered before storage responds');
  h.storage.writes[0].reject(new Error('Synthetic write failure'));
  await assert.rejects(saving, /Synthetic write failure/);
  assert.equal(h.render().view, 'compact');
  assert.equal(h.render().saving, false);
  assert.equal(h.storage.saved, 'compact');
  const retry = h.render().setView('expanded');
  assert.equal(h.storage.writes.length, 2);
  h.storage.writes[1].resolve(); await retry;
  assert.equal(h.render().view, 'expanded');
});

test('rapid repeated view actions perform one write until the pending save settles', async () => {
  const h = harness(); h.render();
  h.storage.reads[0].resolve(null); await drain();
  const actions = h.render();
  const first = actions.setView('compact');
  await actions.setView('expanded');
  await actions.setView('compact');
  assert.equal(h.storage.writes.length, 1);
  assert.equal(h.render().saving, true);
  h.storage.writes[0].resolve(); await first;
  assert.equal(h.render().view, 'compact');
  const next = actions.setView('expanded');
  h.storage.writes[1].resolve(); await next;
  assert.equal(h.render().view, 'expanded', 'The original callback remains valid after a state update');
});

test('a late saved preference cannot overwrite a newly chosen view during hydration', async () => {
  const h = harness(localStorage('compact'));
  const actions = h.render();
  const saving = actions.setView('expanded');
  h.storage.writes[0].resolve(); await saving;
  h.storage.reads[0].resolve('compact'); await drain();
  assert.equal(h.render().view, 'expanded');
  assert.equal(h.render().ready, true);
  assert.equal(h.storage.saved, 'expanded');
});

test('a hydration response arriving during a save cannot apply the old view', async () => {
  const h = harness(localStorage('compact'));
  const saving = h.render().setView('expanded');
  h.storage.reads[0].resolve('compact'); await drain();
  assert.equal(h.render().view, 'expanded');
  assert.equal(h.render().saving, true);
  h.storage.writes[0].resolve(); await saving;
  assert.equal(h.render().view, 'expanded');
});

test('storage hydration after leaving the screen cannot update unmounted state', async () => {
  const h = harness(); h.render(); h.unmount();
  h.storage.reads[0].resolve('compact'); await drain();
  assert.equal(h.updatesAfterUnmount, 0);
});

test('a preference save may complete after leaving without updating unmounted state', async () => {
  const h = harness(); h.render();
  h.storage.reads[0].resolve(null); await drain();
  const actions = h.render();
  const saving = actions.setView('compact'); h.unmount();
  h.storage.writes[0].resolve(); await saving;
  await actions.setView('expanded');
  assert.equal(h.storage.saved, 'compact');
  assert.equal(h.storage.writes.length, 1);
  assert.equal(h.updatesAfterUnmount, 0);
});
