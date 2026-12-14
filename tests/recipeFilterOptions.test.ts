import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import type * as FilterHook from '../src/hooks/useRecipeFilterOptions';
import type { RecipeTag } from '../src/types';

type Result = ReturnType<typeof FilterHook.useRecipeFilterOptions>;
type Kind = 'tags' | 'categories' | 'tools' | 'foods';
interface Deferred { resolve: (value: { items: RecipeTag[] }) => void; reject: (error: Error) => void }
interface Requests { tags: Deferred[]; categories: Deferred[]; tools: Deferred[]; foods: Deferred[] }
interface MemoSlot<T> { deps: readonly unknown[]; value: T }
interface EffectSlot { deps: readonly unknown[]; cleanup?: () => void }
interface Frame { slots: unknown[]; effects: Array<() => void>; mounted: boolean; cursor: number; writesAfterUnmount: number }
const drain = () => new Promise<void>(resolve => setImmediate(resolve));
const sameDeps = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((item, index) => Object.is(item, b[index]));
const source = ts.transpileModule(readFileSync('src/hooks/useRecipeFilterOptions.ts', 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;

function harness() {
  const requests: Requests = { tags: [], categories: [], tools: [], foods: [] };
  let active: Frame;
  // SAFETY: the active hook frame has a fixed hook order and initializes each slot.
  const slot = <T>(frame: Frame, index: number): T => frame.slots[index] as T;
  const react = {
    useState<T>(initial: T) {
      const frame = active; const index = frame.cursor++;
      if (!(index in frame.slots)) frame.slots[index] = initial;
      return [slot<T>(frame, index), (next: T | ((previous: T) => T)) => {
        if (!frame.mounted) frame.writesAfterUnmount++;
        // SAFETY: a React functional updater receives the previous state value.
        // eslint-disable-next-line anti-slop/no-runtime-typeof
        frame.slots[index] = typeof next === 'function' ? (next as (previous: T) => T)(slot<T>(frame, index)) : next;
      }] as const;
    },
    useRef<T>(initial: T) {
      const frame = active; const index = frame.cursor++;
      if (!(index in frame.slots)) frame.slots[index] = { current: initial };
      return slot<{ current: T }>(frame, index);
    },
    useCallback<T>(callback: T, deps: readonly unknown[]) {
      const frame = active; const index = frame.cursor++;
      const previous = slot<MemoSlot<T> | undefined>(frame, index);
      if (!previous || !sameDeps(previous.deps, deps)) frame.slots[index] = { deps, value: callback };
      return slot<MemoSlot<T>>(frame, index).value;
    },
    useEffect(effect: () => void | (() => void), deps: readonly unknown[]) {
      const frame = active; const index = frame.cursor++;
      const previous = slot<EffectSlot | undefined>(frame, index);
      if (previous && sameDeps(previous.deps, deps)) return;
      const state: EffectSlot = { deps }; frame.slots[index] = state;
      frame.effects.push(() => { previous?.cleanup?.(); const cleanup = effect(); if (cleanup) state.cleanup = cleanup; });
    },
  };
  const request = (kind: Kind) => new Promise<{ items: RecipeTag[] }>((resolve, reject) => requests[kind].push({ resolve, reject }));
  const exports = {};
  vm.runInNewContext(source, { exports, require: (name: string) => {
    if (name === 'react') return react;
    assert.equal(name, '../lib/mealieApi');
    return { api: { getTags: () => request('tags'), getCategories: () => request('categories'), getTools: () => request('tools'), getFoods: () => request('foods') } };
  } });
  // SAFETY: executing the real hook module populated its public exports.
  const hook = exports as typeof FilterHook;
  const create = () => {
    const frame: Frame = { slots: [], effects: [], mounted: true, cursor: 0, writesAfterUnmount: 0 };
    const render = (): Result => {
      active = frame; frame.cursor = 0;
      const value = hook.useRecipeFilterOptions();
      while (frame.effects.length) frame.effects.shift()!();
      return value;
    };
    return { render, unmount: () => {
      for (const state of frame.slots) {
        // SAFETY: only effect slots expose cleanup; optional access skips other hooks.
        const effect = state as EffectSlot | undefined; effect?.cleanup?.();
      }
      frame.mounted = false;
    }, writesAfterUnmount: () => frame.writesAfterUnmount };
  };
  const resolve = (index: number, name = 'complete') => {
    for (const kind of ['tags', 'categories', 'tools', 'foods'] as const) {
      requests[kind][index].resolve({ items: [{ id: `${name}-${kind}`, slug: `${name}-${kind}`, name: `${name} ${kind}` }] });
    }
  };
  return { requests, create, resolve, clear: hook.clearRecipeFilterOptionsCache };
}

test('one failed family remains an explicit error, never populates the cache, and retries all options once', async () => {
  const h = harness(); const first = h.create();
  void first.render().ensureLoaded(); void first.render().ensureLoaded();
  assert.equal(h.requests.tags.length, 1); assert.equal(first.render().loading, true);
  h.requests.tags[0].resolve({ items: [] }); h.requests.categories[0].reject(new Error('Synthetic category failure'));
  h.requests.tools[0].resolve({ items: [] }); h.requests.foods[0].resolve({ items: [] }); await drain();
  assert.equal(first.render().error, true); assert.equal(first.render().loaded, false); assert.equal(first.render().loading, false);
  assert.equal(first.render().options.categories.length, 0);
  void first.render().ensureLoaded(); void first.render().ensureLoaded();
  assert.equal(h.requests.foods.length, 2);
  h.resolve(1); await drain();
  assert.equal(first.render().error, false); assert.equal(first.render().loaded, true);
  assert.equal(first.render().options.foods[0].id, 'complete-foods');
  const later = h.create(); assert.equal(later.render().loaded, true); await later.render().ensureLoaded();
  assert.equal(h.requests.tags.length, 2, 'Only complete successful options are reused across screens');
});

test('concurrent subscribers share requests and closing one does not cancel the others or write its unmounted state', async () => {
  const h = harness(); const first = h.create(); void first.render().ensureLoaded();
  const second = h.create(); assert.equal(second.render().loading, true); void second.render().ensureLoaded();
  first.unmount(); const reopened = h.create(); void reopened.render().ensureLoaded();
  assert.equal(h.requests.tags.length, 1);
  h.resolve(0); await drain();
  assert.equal(second.render().loaded, true); assert.equal(reopened.render().loaded, true);
  assert.equal(first.writesAfterUnmount(), 0);
});

test('logout/session invalidation ignores old success and failure without clearing a newer shared request', async () => {
  for (const oldFails of [false, true]) {
    const h = harness(); const first = h.create(); void first.render().ensureLoaded();
    h.clear(); assert.equal(first.render().loaded, false); void first.render().ensureLoaded();
    if (oldFails) h.requests.tags[0].reject(new Error('Obsolete session failure')); else h.resolve(0, 'obsolete');
    await drain();
    assert.equal(first.render().error, false); assert.equal(first.render().loading, true);
    const second = h.create(); void second.render().ensureLoaded();
    assert.equal(h.requests.tags.length, 2, 'An obsolete finally must not discard the new session request');
    h.resolve(1, 'current'); await drain();
    assert.equal(first.render().options.tags[0].id, 'current-tags'); assert.equal(second.render().loaded, true);
    const later = h.create(); assert.equal(later.render().options.tags[0].id, 'current-tags');
  }
});

test('the Recipes tab reads only categories for its shortcuts; tags, utensils and foods wait for the filter sheet', async () => {
  const h = harness(); const tab = h.create();
  void tab.render().ensureCategories(); void tab.render().ensureCategories();
  assert.equal(h.requests.categories.length, 1);
  assert.deepEqual([h.requests.tags.length, h.requests.tools.length, h.requests.foods.length], [0, 0, 0]);
  h.requests.categories[0].resolve({ items: [{ id: 'dinner', name: 'Dinner', slug: 'dinner' }] }); await drain();
  assert.equal(tab.render().options.categories[0].slug, 'dinner');
  assert.equal(tab.render().loaded, false, 'The filter sheet still needs its full lists');
  const returning = h.create(); assert.equal(returning.render().options.categories[0].slug, 'dinner');
  await returning.render().ensureCategories();
  assert.equal(h.requests.categories.length, 1, 'Later visits reuse the session copy');
  const opening = tab.render().ensureLoaded();
  assert.equal(h.requests.foods.length, 1, 'Opening the sheet reads everything once');
  assert.equal(tab.render().loading, true);
  for (const kind of ['tags', 'categories', 'tools', 'foods'] as const) h.requests[kind].at(-1)!.resolve({ items: [] });
  await opening;
  assert.equal(tab.render().loading, false, 'The sheet leaves its spinner once everything is read');
  assert.equal(tab.render().loaded, true);
  h.clear();
  assert.equal(h.create().render().options.categories.length, 0, 'Another session starts without the previous categories');
});

test('a failed category read leaves the shortcuts empty and is retried on the next visit', async () => {
  const h = harness(); const tab = h.create();
  void tab.render().ensureCategories();
  h.requests.categories[0].reject(new Error('Synthetic offline')); await drain();
  assert.equal(tab.render().options.categories.length, 0); assert.equal(tab.render().error, false);
  void tab.render().ensureCategories();
  assert.equal(h.requests.categories.length, 2);
});
