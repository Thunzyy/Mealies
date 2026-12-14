import assert from 'node:assert/strict';
import test from 'node:test';
import { activityProps, planAlarm, selectEntry, shouldShow, type CookActivityCopy, type CookActivityEntry } from '../src/lib/cookActivity';
import type { CookTimerRecord } from '../src/lib/cookTimerRecord';

const copy: CookActivityCopy = {
  step: (current, total) => `Step ${current}/${total}`,
  timerDone: 'Timer done',
  paused: 'Paused',
  alarmTitle: 'Timer finished',
  alarmBody: (name, label) => (label ? `${name} · ${label}` : name),
  dismiss: 'Dismiss',
};

const timer = (patch: Partial<CookTimerRecord> = {}): CookTimerRecord => ({
  v: 1, recipeId: 'slug', recipeName: 'Tarte', label: null, status: 'running', deadline: 61000, remainingMs: 60000,
  durationMs: 60000, stepIndex: 2, stepCount: 7, stepTitle: null, finishedAt: null, touchedAt: 1, ...patch,
});

const entry = (patch: Partial<CookActivityEntry> = {}): CookActivityEntry => ({
  instanceId: 'a', recipeId: 'slug', recipeName: 'Tarte', cookModeOpen: true, stepIndex: 2, stepCount: 7,
  stepTitle: null, timer: null, touchedAt: 1, ...patch,
});

test('step line, short text and progress follow the current step', () => {
  const titled = activityProps(entry({ stepTitle: 'Pâte' }), copy, 0);
  assert.equal(titled.stepLine, 'Step 3/7 · Pâte');
  assert.equal(titled.stepShort, '3/7');
  assert.equal(titled.progress, 3 / 7);
  assert.equal(activityProps(entry(), copy, 0).stepLine, 'Step 3/7');
  const none = activityProps(entry({ stepCount: 0, stepIndex: 0 }), copy, 0);
  assert.equal(none.stepLine, '');
  assert.equal(none.stepShort, '');
  assert.equal(none.progress, 0);
  assert.equal(none.timer, 'none');
  assert.equal(none.timerText, null);
});

test('running timer exposes its interval, paused and finished expose text', () => {
  const running = activityProps(entry({ timer: timer({ label: 'Four' }) }), copy, 1000);
  assert.equal(running.timer, 'running');
  assert.equal(running.timerStart, 1000);
  assert.equal(running.timerEnd, 61000);
  assert.equal(running.timerText, null);
  // The timer's own label stays in the app: the activity already shows the step.
  assert.equal('timerLabel' in running, false);
  assert.equal(running.dismissText, 'Dismiss');
  const paused = activityProps(entry({ timer: timer({ status: 'paused', deadline: null, remainingMs: 6750 }) }), copy, 0);
  assert.equal(paused.timer, 'paused');
  assert.equal(paused.timerText, '00:07');
  assert.equal(paused.timerEnd, null);
  const finished = activityProps(entry({ timer: timer({ status: 'finished', deadline: null, remainingMs: 0, finishedAt: 5 }) }), copy, 0);
  assert.equal(finished.timer, 'finished');
  assert.equal(finished.timerText, 'Timer done');
});

test('selectEntry picks the most recently touched shown entry', () => {
  assert.equal(shouldShow(entry({ cookModeOpen: false })), false);
  assert.equal(shouldShow(entry({ cookModeOpen: false, timer: timer() })), true);
  const hidden = entry({ instanceId: 'h', cookModeOpen: false, touchedAt: 99 });
  const older = entry({ instanceId: 'o', touchedAt: 2 });
  const newer = entry({ instanceId: 'n', cookModeOpen: false, timer: timer(), touchedAt: 3 });
  assert.equal(selectEntry([hidden, older, newer])?.instanceId, 'n');
  assert.equal(selectEntry([hidden]), null);
  assert.equal(selectEntry([]), null);
});

test('planAlarm schedules, cancels and keeps exactly as the timer changes', () => {
  const running = timer({ label: 'Four' });
  const paused = timer({ status: 'paused', deadline: null, remainingMs: 30000 });
  const resumed = timer({ deadline: 95000, remainingMs: 30000 });
  const finished = timer({ status: 'finished', deadline: null, remainingMs: 0, finishedAt: 61000 });
  assert.deepEqual(planAlarm(null, running, 'slug', copy, 1000),
    { kind: 'schedule', id: 'cook-timer-alarm-slug', at: 61000, title: 'Timer finished', body: 'Tarte · Four' });
  assert.deepEqual(planAlarm(running, paused, 'slug', copy, 31000), { kind: 'cancel', id: 'cook-timer-alarm-slug' });
  assert.deepEqual(planAlarm(paused, resumed, 'slug', copy, 65000),
    { kind: 'schedule', id: 'cook-timer-alarm-slug', at: 95000, title: 'Timer finished', body: 'Tarte' });
  assert.deepEqual(planAlarm(running, null, 'slug', copy, 2000), { kind: 'cancel', id: 'cook-timer-alarm-slug' });
  assert.deepEqual(planAlarm(running, { ...running, stepIndex: 3 }, 'slug', copy, 2000), { kind: 'keep' });
  assert.deepEqual(planAlarm(running, finished, 'slug', copy, 61000), { kind: 'keep' });
  assert.deepEqual(planAlarm(null, finished, 'slug', copy, 70000), { kind: 'keep' });
  assert.deepEqual(planAlarm(null, running, 'slug', copy, 61000), { kind: 'keep' });
  assert.deepEqual(planAlarm(null, paused, 'slug', copy, 0), { kind: 'keep' });
  assert.deepEqual(planAlarm(null, null, 'slug', copy, 0), { kind: 'keep' });
});
