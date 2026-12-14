import test from 'node:test';
import assert from 'node:assert/strict';
import { createGeneratedPhotos } from '../src/lib/imageGeneration/generatedPhotos';
import { ImageGenerationError } from '../src/lib/imageGeneration/errors';

function harness() {
  const pending: { prompt: string; signal: AbortSignal; resolve: (uri: string) => void; reject: (error: Error) => void }[] = [];
  const discarded: string[] = [];
  const photos = createGeneratedPhotos({
    draw: (prompt, signal) => new Promise((resolve, reject) => { pending.push({ prompt, signal, resolve, reject }); }),
    discard: uri => { discarded.push(uri); },
  });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  return { photos, pending, discarded, settle };
}

test('a drawn picture waits for Use; Discard deletes it and nothing else happens', async () => {
  const { photos, pending, discarded, settle } = harness();
  photos.draw('dish', 'a dish');
  assert.deepEqual(photos.getSnapshot().get('dish'), { status: 'drawing' });
  pending[0].resolve('file:///cache/a.jpg'); await settle();
  assert.deepEqual(photos.getSnapshot().get('dish'), { status: 'ready', uri: 'file:///cache/a.jpg' });
  assert.equal(photos.take('dish'), 'file:///cache/a.jpg');
  assert.ok(photos.getSnapshot().has('dish'), 'Taking it for upload keeps it shown until the upload ends');
  photos.discard('dish');
  assert.equal(photos.getSnapshot().has('dish'), false);
  assert.deepEqual(discarded, ['file:///cache/a.jpg']);
});

test('Regenerate cancels nothing written, replaces the picture and deletes the old file', async () => {
  const { photos, pending, discarded, settle } = harness();
  photos.draw('step-1', 'knead');
  pending[0].resolve('file:///cache/1.jpg'); await settle();
  photos.redraw('step-1');
  assert.equal(pending[1].prompt, 'knead');
  assert.deepEqual(discarded, ['file:///cache/1.jpg']);
  assert.deepEqual(photos.getSnapshot().get('step-1'), { status: 'drawing' });
  photos.draw('step-1', 'knead again');
  assert.equal(pending[1].signal.aborted, true, 'One drawing at a time for a target');
  pending[1].resolve('file:///cache/late.jpg'); await settle();
  assert.ok(discarded.includes('file:///cache/late.jpg'), 'A late answer for a replaced drawing is deleted');
  assert.deepEqual(photos.getSnapshot().get('step-1'), { status: 'drawing' });
});

test('a failure is kept with its reason; a cancelled drawing simply disappears', async () => {
  const { photos, pending, settle } = harness();
  photos.draw('dish', 'p');
  pending[0].reject(new ImageGenerationError('quota')); await settle();
  assert.deepEqual(photos.getSnapshot().get('dish'), { status: 'failed', reason: 'quota' });
  photos.redraw('dish');
  pending[1].reject(new ImageGenerationError('cancelled')); await settle();
  assert.equal(photos.getSnapshot().has('dish'), false);
});

test('closing the editor cancels drawings and deletes every unused picture', async () => {
  const { photos, pending, discarded, settle } = harness();
  photos.draw('dish', 'p'); photos.draw('s', 'q');
  pending[0].resolve('file:///cache/d.jpg'); await settle();
  photos.close();
  assert.equal(pending[1].signal.aborted, true);
  assert.deepEqual(discarded, ['file:///cache/d.jpg']);
  pending[1].resolve('file:///cache/s.jpg'); await settle();
  assert.deepEqual(discarded, ['file:///cache/d.jpg', 'file:///cache/s.jpg']);
  photos.draw('dish', 'p');
  assert.equal(pending.length, 2, 'A closed editor draws nothing');
});
