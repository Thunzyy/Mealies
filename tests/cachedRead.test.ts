import test from 'node:test';
import assert from 'node:assert/strict';
import { cachedRead } from '../src/lib/cachedRead';

test('concurrent and later requests share one storage read until it is forgotten', async () => {
  let reads = 0;
  const value = cachedRead(async () => ++reads);
  assert.deepEqual(await Promise.all([value.get(), value.get(), value.get()]), [1, 1, 1]);
  assert.equal(await value.get(), 1);
  assert.equal(reads, 1);
  assert.equal(value.peek(), 1);
  value.forget();
  assert.equal(value.peek(), undefined);
  assert.equal(await value.get(), 2, 'A saved credential is read again');
});

test('a failed read is not remembered and a read started before a write cannot replace the new value', async () => {
  let fail = true;
  const value = cachedRead(async () => { if (fail) throw new Error('Storage unavailable'); return 'stored'; });
  await assert.rejects(value.get(), /Storage unavailable/);
  fail = false;
  assert.equal(await value.get(), 'stored');

  let release!: (token: string) => void;
  let next = 'old-token';
  const slow = cachedRead(() => next === 'old-token' ? new Promise<string>(resolve => { release = resolve; }) : Promise.resolve(next));
  const pendingOld = slow.get();
  next = 'new-token'; slow.forget();
  assert.equal(await slow.get(), 'new-token');
  release('old-token'); await pendingOld;
  assert.equal(slow.peek(), 'new-token');
  assert.equal(await slow.get(), 'new-token');
});
