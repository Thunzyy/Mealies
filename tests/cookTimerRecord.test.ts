import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_TIMER_SECONDS, createCountdown, pauseCountdown, startCountdown } from '../src/lib/countdown';
import {
  COOK_TIMER_PREFIX, FINISHED_RETENTION_MS, PAUSED_RETENTION_MS, cookAlarmId, cookTimerKey, cookTimerScope, readCookTimerRecord,
  recordFromCountdown, restoreCountdown, type CookTimerRecord,
} from '../src/lib/cookTimerRecord';

const meta = { recipeId: 'tarte', recipeName: 'Tarte', label: 'Four', stepIndex: 1, stepCount: 4, stepTitle: 'Cuisson', touchedAt: 5 };

test('scope and key are normalised and scoped', () => {
  const scope = cookTimerScope('https://m.example/ ', 'u1');
  assert.ok(scope);
  assert.equal(scope, cookTimerScope('https://m.example', 'u1'));
  assert.notEqual(scope, cookTimerScope('https://m.example', 'u2'));
  assert.equal(cookTimerScope('ftp://x', 'u'), null);
  assert.equal(cookTimerScope('', 'u'), null);
  assert.equal(cookTimerScope('https://m.example', ' '), null);
  const key = cookTimerKey(scope!, 'pâte à crêpes');
  assert.ok(key.startsWith(`${COOK_TIMER_PREFIX}${scope}:`));
  assert.ok(key.endsWith(encodeURIComponent('pâte à crêpes')));
  assert.equal(cookAlarmId('tarte'), 'cook-timer-alarm-tarte');
});

test('idle countdown produces no record', () => {
  assert.equal(recordFromCountdown(createCountdown(), meta, 0), null);
});

test('running record round-trips and restores the same deadline', () => {
  const record = recordFromCountdown(startCountdown(createCountdown(), 60, 1000), meta, 1000);
  assert.ok(record);
  assert.equal(record.status, 'running');
  assert.equal(record.deadline, 61000);
  assert.deepEqual(readCookTimerRecord(JSON.stringify(record), 2000), record);
  const restored = restoreCountdown(record, 31000);
  assert.equal(restored.status, 'running');
  assert.equal(restored.deadline, 61000);
  assert.equal(restored.remainingMs, 30000);
  assert.equal(restored.durationMs, 60000);
  assert.equal(restored.completionId, 0);
});

test('paused restores remaining time', () => {
  const paused = pauseCountdown(startCountdown(createCountdown(), 10, 1000), 4250);
  const record = recordFromCountdown(paused, meta, 4250)!;
  const restored = restoreCountdown(readCookTimerRecord(JSON.stringify(record), 90000)!, 90000);
  assert.equal(restored.status, 'paused');
  assert.equal(restored.remainingMs, 6750);
  assert.equal(restored.deadline, null);
});

test('past deadline restores finished with completionId 0', () => {
  const record = recordFromCountdown(startCountdown(createCountdown(), 60, 1000), meta, 1000)!;
  const restored = restoreCountdown(record, 70000);
  assert.equal(restored.status, 'finished');
  assert.equal(restored.remainingMs, 0);
  assert.equal(restored.deadline, null);
  assert.equal(restored.completionId, 0);
});

test('finished countdown records when it finished', () => {
  const finished = { ...startCountdown(createCountdown(), 10, 0), status: 'finished' as const, remainingMs: 0, deadline: null, completionId: 1 };
  const record = recordFromCountdown(finished, meta, 12000)!;
  assert.equal(record.status, 'finished');
  assert.equal(record.finishedAt, 12000);
  assert.equal(restoreCountdown(record, 13000).status, 'finished');
});

test('invalid records are ignored', () => {
  const valid = recordFromCountdown(startCountdown(createCountdown(), 60, 1000), meta, 1000)!;
  const finished: CookTimerRecord = { ...valid, status: 'finished', deadline: null, remainingMs: 0, finishedAt: 1000 };
  const bad: unknown[] = [
    '{', '[]', 'null', '42', { v: 2 }, { ...valid, v: 2 }, { ...valid, status: 'idle' }, { ...valid, durationMs: -1 },
    { ...valid, durationMs: MAX_TIMER_SECONDS * 1000 + 1000 }, { ...valid, recipeId: '' }, { ...valid, deadline: 'x' },
    { ...valid, remainingMs: Number.NaN }, { ...valid, stepIndex: -1 },
  ];
  assert.equal(readCookTimerRecord(null, 0), null);
  for (const item of ['{', '[]', 'null', '42']) assert.equal(readCookTimerRecord(item, 2000), null, item);
  for (const item of bad.slice(4)) assert.equal(readCookTimerRecord(JSON.stringify(item), 2000), null, JSON.stringify(item));
  assert.ok(readCookTimerRecord(JSON.stringify(finished), 1000 + FINISHED_RETENTION_MS));
  assert.equal(readCookTimerRecord(JSON.stringify(finished), 1001 + FINISHED_RETENTION_MS), null);
});

test('review C1: stale running and paused records expire', () => {
  const running = recordFromCountdown(startCountdown(createCountdown(), 60, 1000), meta, 1000)!;
  assert.ok(readCookTimerRecord(JSON.stringify(running), 61000 + FINISHED_RETENTION_MS));
  assert.equal(readCookTimerRecord(JSON.stringify(running), 61001 + FINISHED_RETENTION_MS), null);
  const paused = recordFromCountdown(pauseCountdown(startCountdown(createCountdown(), 60, 1000), 2000), meta, 2000)!;
  assert.ok(readCookTimerRecord(JSON.stringify(paused), paused.touchedAt + PAUSED_RETENTION_MS));
  assert.equal(readCookTimerRecord(JSON.stringify(paused), paused.touchedAt + PAUSED_RETENTION_MS + 1), null);
});
