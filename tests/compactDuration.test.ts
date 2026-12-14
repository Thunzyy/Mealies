import assert from 'node:assert/strict';
import test from 'node:test';
import { compactDuration } from '../src/lib/compactDuration';

test('recipe facts shorten durations without losing ranges or notes', () => {
  assert.equal(compactDuration('30 min'), '30m');
  assert.equal(compactDuration('30min'), '30m');
  assert.equal(compactDuration('1 h 05 min'), '1h05m');
  assert.equal(compactDuration('2 h'), '2h');
  assert.equal(compactDuration('20–30 minutes + repos'), '20–30m + repos');
  assert.equal(compactDuration('overnight'), 'overnight');
});
