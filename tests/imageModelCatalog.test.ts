import test from 'node:test';
import assert from 'node:assert/strict';
import { createModelCatalog } from '../src/lib/imageGeneration/modelCatalog';
import { ImageGenerationError } from '../src/lib/imageGeneration/errors';
import type { ImageGenerationState } from '../src/lib/imageGeneration/settingsStore';

const state: ImageGenerationState = {
  loaded: true, hasKey: true, settings: { provider: 'google', endpoint: '', model: 'image', auto: false },
};

test('opening image settings shares the warm request and has a synchronous model on return', async () => {
  let count = 0;
  const catalog = createModelCatalog(async (_, key) => {
    count++;
    assert.equal(key, null);
    return ['image', 'image', ' ', 'other'];
  });
  assert.equal(catalog.preload({ ...state, loaded: false }), undefined);
  assert.equal(catalog.preload({ ...state, hasKey: false }), undefined);
  const ahead = catalog.preload(state);
  assert.equal(catalog.preload(state), ahead);
  await ahead;
  assert.deepEqual(catalog.peek(state), { status: 'ready', models: ['image', 'other'] });
  await catalog.preload(state);
  assert.equal(count, 1);
});

test('a replaced key gets a fresh list and a late previous response cannot replace it', async () => {
  let resolve!: (models: string[]) => void;
  let calls = 0;
  const catalog = createModelCatalog(async () => ++calls === 1 ? new Promise<string[]>(done => { resolve = done; }) : ['new']);
  const old = catalog.preload(state);
  const updated = { ...state };
  assert.equal(catalog.peek(updated), undefined);
  await catalog.preload(updated);
  resolve(['old']);
  await old;
  assert.deepEqual(catalog.peek(updated), { status: 'ready', models: ['new'] });
  assert.equal(catalog.peek(state), undefined);
});

test('a failed preload can be retried immediately', async () => {
  let failed = false;
  const catalog = createModelCatalog(async () => {
    if (!failed) { failed = true; throw new ImageGenerationError('network'); }
    return ['image'];
  });
  assert.deepEqual(await catalog.preload(state), { status: 'failed', reason: 'network' });
  assert.deepEqual(await catalog.preload(state, true), { status: 'ready', models: ['image'] });
});
