import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { ensureRecipeClassification, type ClassificationResult } from '../src/lib/recipeClassification';
import type { RecipeTag } from '../src/types';

const source = readFileSync('src/components/ClassificationCreateDialog.tsx', 'utf8');
const handlers = source.slice(source.indexOf('  const close ='), source.indexOf('  return <FormDialog'));

function harness() {
  let reads = 0, writes = 0, closes = 0;
  let resolveRead!: (value: { items: RecipeTag[] }) => void;
  let resolveWrite!: (value: RecipeTag) => void;
  const completed: ClassificationResult[] = [];
  const context = {
    active: { current: true }, inFlight: { current: false }, completed: { current: false },
    name: 'New synthetic tag', kind: 'tags', isCurrent: () => true, ensureRecipeClassification,
    setBusy: () => {}, setError: () => {}, t: (key: string) => key,
    onClose: () => { closes++; }, onCreated: (value: ClassificationResult) => { completed.push(value); },
    api: {
      getTags: () => { reads++; return new Promise<{ items: RecipeTag[] }>(resolve => { resolveRead = resolve; }); },
      createTag: () => { writes++; return new Promise<RecipeTag>(resolve => { resolveWrite = resolve; }); },
    },
    submit: async () => {}, close: () => {},
  };
  vm.runInNewContext(ts.transpileModule(handlers + '\nglobalThis.submit = submit; globalThis.close = close;', {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, context);
  return { context, completed, read: () => resolveRead({ items: [] }), write: () => resolveWrite({ id: 'synthetic', name: 'New synthetic tag', slug: 'new-synthetic-tag' }),
    stats: () => ({ reads, writes, closes }) };
}

test('actual dialog blocks double submissions during reads and POSTs, then remains locked until unmount', async () => {
  const h = harness();
  const pending = h.context.submit(); await h.context.submit();
  assert.deepEqual(h.stats(), { reads: 1, writes: 0, closes: 0 });
  h.read(); await new Promise(resolve => setImmediate(resolve));
  await h.context.submit(); h.context.close();
  assert.deepEqual(h.stats(), { reads: 1, writes: 1, closes: 0 });
  h.write(); await pending; await h.context.submit();
  assert.deepEqual(h.stats(), { reads: 1, writes: 1, closes: 1 });
  assert.equal(h.completed.length, 1);
});

test('closing or changing the editor scope prevents any late selection or creation', async () => {
  const cancelled = harness(); cancelled.context.close(); await cancelled.context.submit();
  assert.deepEqual(cancelled.stats(), { reads: 0, writes: 0, closes: 1 });
  const switched = harness();
  const pending = switched.context.submit(); switched.context.isCurrent = () => false; switched.read(); await pending;
  assert.deepEqual(switched.stats(), { reads: 1, writes: 0, closes: 0 });
  assert.equal(switched.completed.length, 0);
});
