import test from 'node:test';
import assert from 'node:assert/strict';
import { dropToast, MAX_TOASTS, pushToast, TOAST_DURATION_MS } from '../web/toastQueue';

test('toasts keep at most three, oldest leaving first', () => {
  let queue = pushToast([], { id: 1, message: 'a', tone: 'success' });
  for (const id of [2, 3, 4]) queue = pushToast(queue, { id, message: String(id), tone: 'success' });
  assert.equal(queue.length, MAX_TOASTS);
  assert.deepEqual(queue.map(item => item.id), [2, 3, 4]);
});

test('the same message replaces the previous one instead of stacking', () => {
  const queue = pushToast(pushToast([], { id: 1, message: 'Enregistré', tone: 'success' }), { id: 2, message: 'Enregistré', tone: 'success' });
  assert.deepEqual(queue.map(item => item.id), [2]);
});

test('dropping removes only the matching toast', () => {
  const queue = pushToast(pushToast([], { id: 1, message: 'a', tone: 'success' }), { id: 2, message: 'b', tone: 'error' });
  assert.deepEqual(dropToast(queue, 1).map(item => item.id), [2]);
});

test('errors stay longer than confirmations', () => {
  assert.ok(TOAST_DURATION_MS.error > TOAST_DURATION_MS.success);
});
