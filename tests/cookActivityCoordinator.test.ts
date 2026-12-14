import assert from 'node:assert/strict';
import test from 'node:test';
import type { CookActivityCopy, CookActivityEntry, CookActivityProps } from '../src/lib/cookActivity';
import { CookActivityCoordinator, type ActivityHost, type AlarmPort, type StoragePort } from '../src/lib/cookActivityCoordinator';
import { cookTimerKey, type CookTimerRecord } from '../src/lib/cookTimerRecord';

const copy: CookActivityCopy = {
  step: (c, t) => `Step ${c}/${t}`, timerDone: 'Done', paused: 'Paused', alarmTitle: 'Timer', alarmBody: name => name, dismiss: 'Dismiss',
};

function setup(start = 1000) {
  let now = start;
  const calls: string[] = [];
  const shown: (CookActivityProps | null)[] = [];
  const data = new Map<string, string>();
  let existing = false;
  const host: ActivityHost = {
    async show(props) { calls.push(`show:${props.recipeName}:${props.timer}`); shown.push(props); },
    async end(final) { calls.push(`end:${final ? final.timer : 'none'}`); shown.push(null); },
    async adopt() { calls.push('adopt'); return existing; },
  };
  const alarm: AlarmPort = {
    async schedule(id, at) { calls.push(`schedule:${id}:${at}`); },
    async cancel(id) { calls.push(`cancel:${id}`); },
  };
  const storage: StoragePort = {
    async get(key) { return data.get(key) ?? null; },
    async set(key, value) { data.set(key, value); },
    async remove(key) { data.delete(key); },
    async keys() { return [...data.keys()]; },
  };
  const coordinator = new CookActivityCoordinator({ host, alarm, storage, now: () => now, copy: () => copy });
  coordinator.setScope('scope');
  return {
    coordinator, calls, shown, data,
    setNow: (value: number) => { now = value; },
    setExisting: (value: boolean) => { existing = value; },
  };
}

const record = (patch: Partial<CookTimerRecord> = {}): CookTimerRecord => ({
  v: 1, recipeId: 'a', recipeName: 'A', label: null, status: 'running', deadline: 61000, remainingMs: 60000,
  durationMs: 60000, stepIndex: 0, stepCount: 3, stepTitle: null, finishedAt: null, touchedAt: 1000, ...patch,
});

const entry = (patch: Partial<CookActivityEntry> = {}): CookActivityEntry => ({
  instanceId: 'i-a', recipeId: 'a', recipeName: 'A', cookModeOpen: true, stepIndex: 0, stepCount: 3,
  stepTitle: null, timer: null, touchedAt: 1000, ...patch,
});

const count = (calls: string[], prefix: string) => calls.filter(call => call.startsWith(prefix)).length;

test('opening cook mode shows the activity without alarm', async () => {
  const { coordinator, calls } = setup();
  await coordinator.upsert(entry());
  assert.deepEqual(calls, ['show:A:none']);
});

test('start schedules once; same deadline update keeps it', async () => {
  const { coordinator, calls, data } = setup();
  await coordinator.upsert(entry());
  await coordinator.upsert(entry({ timer: record() }));
  await coordinator.upsert(entry({ timer: record({ stepIndex: 1 }), stepIndex: 1 }));
  assert.equal(count(calls, 'schedule:cook-timer-alarm-a:61000'), 1);
  assert.equal(count(calls, 'schedule'), 1);
  assert.ok(data.get(cookTimerKey('scope', 'a')));
});

test('pause cancels the alarm and resume reschedules the new deadline', async () => {
  const { coordinator, calls } = setup();
  await coordinator.upsert(entry({ timer: record() }));
  await coordinator.upsert(entry({ timer: record({ status: 'paused', deadline: null, remainingMs: 30000 }) }));
  assert.ok(calls.includes('cancel:cook-timer-alarm-a'));
  await coordinator.upsert(entry({ timer: record({ deadline: 95000, remainingMs: 30000 }) }));
  assert.ok(calls.includes('schedule:cook-timer-alarm-a:95000'));
});

test('reset with cook mode closed ends the activity and removes the record', async () => {
  const { coordinator, calls, data } = setup();
  await coordinator.upsert(entry({ cookModeOpen: false, timer: record() }));
  await coordinator.upsert(entry({ cookModeOpen: false, timer: null }));
  assert.equal(calls.at(-1), 'end:none');
  assert.ok(calls.includes('cancel:cook-timer-alarm-a'));
  assert.equal(data.size, 0);
});

test('abandon cancels alarm and removes record', async () => {
  const { coordinator, calls, data } = setup();
  await coordinator.upsert(entry({ timer: record() }));
  await coordinator.remove('i-a', true);
  assert.ok(calls.includes('cancel:cook-timer-alarm-a'));
  assert.equal(calls.at(-1), 'end:none');
  assert.equal(data.size, 0);
});

test('unmounting without abandon keeps the timer showing and ringing', async () => {
  const { coordinator, calls, data } = setup();
  await coordinator.upsert(entry({ timer: record() }));
  await coordinator.remove('i-a', false);
  assert.equal(count(calls, 'cancel'), 0);
  assert.equal(calls.at(-1), 'show:A:running');
  assert.equal(data.size, 1);
});

test('second recipe keeps first alarm and the activity falls back to it', async () => {
  const { coordinator, calls } = setup();
  await coordinator.upsert(entry({ timer: record() }));
  await coordinator.upsert(entry({ instanceId: 'i-b', recipeId: 'b', recipeName: 'B', touchedAt: 2000,
    timer: record({ recipeId: 'b', recipeName: 'B', deadline: 90000, touchedAt: 2000 }) }));
  assert.equal(calls.at(-1), 'show:B:running');
  assert.ok(calls.includes('schedule:cook-timer-alarm-b:90000'));
  await coordinator.upsert(entry({ instanceId: 'i-b', recipeId: 'b', recipeName: 'B', cookModeOpen: false, touchedAt: 2000, timer: null }));
  assert.equal(count(calls, 'cancel:cook-timer-alarm-a'), 0);
  assert.equal(calls.at(-1), 'show:A:running');
});

test('finished timer shows done text and keeps the record', async () => {
  const { coordinator, shown, data, calls } = setup();
  await coordinator.upsert(entry({ timer: record() }));
  await coordinator.upsert(entry({ timer: record({ status: 'finished', deadline: null, remainingMs: 0, finishedAt: 61000 }) }));
  assert.equal(shown.at(-1)?.timerText, 'Done');
  assert.equal(count(calls, 'cancel'), 0);
  assert.equal(data.size, 1);
});

test('first upsert while idle never erases a stored timer', async () => {
  const { coordinator, data } = setup();
  data.set(cookTimerKey('scope', 'a'), JSON.stringify(record()));
  await coordinator.upsert(entry({ cookModeOpen: false }));
  assert.equal(data.size, 1);
});

test('first idle report after reading a stored timer keeps its alarm', async () => {
  const { coordinator, calls, data } = setup(30000);
  data.set(cookTimerKey('scope', 'a'), JSON.stringify(record()));
  await coordinator.stored('a');
  await coordinator.upsert(entry({ cookModeOpen: false }));
  assert.equal(count(calls, 'cancel'), 0);
  assert.equal(data.size, 1);
});

test('restored running timer is adopted without rescheduling its alarm', async () => {
  const { coordinator, calls, data } = setup(30000);
  data.set(cookTimerKey('scope', 'a'), JSON.stringify(record()));
  const stored = await coordinator.stored('a');
  assert.equal(stored?.deadline, 61000);
  await coordinator.upsert(entry({ timer: stored }));
  assert.equal(count(calls, 'schedule'), 0);
});

test('reconcile shows a stored running timer of this account only', async () => {
  const { coordinator, calls, data } = setup(30000);
  data.set(cookTimerKey('scope', 'a'), JSON.stringify(record()));
  data.set(cookTimerKey('other', 'z'), JSON.stringify(record({ recipeId: 'z', recipeName: 'Z', touchedAt: 9999 })));
  await coordinator.reconcile();
  assert.deepEqual(calls, ['adopt', 'show:A:running']);
  assert.equal(data.size, 2);
});

test('reconcile after deadline does not reschedule and ends with the done text', async () => {
  const { coordinator, calls, data } = setup(70000);
  data.set(cookTimerKey('scope', 'a'), JSON.stringify(record()));
  await coordinator.reconcile();
  assert.equal(count(calls, 'schedule'), 0);
  assert.equal(calls.at(-1), 'end:finished');
});

test('reconcile with nothing stored ends leftover activity and drops invalid records', async () => {
  const { coordinator, calls, data, setExisting } = setup();
  data.set(cookTimerKey('scope', 'bad'), '{');
  setExisting(true);
  await coordinator.reconcile();
  assert.deepEqual(calls, ['adopt', 'end:none']);
  assert.equal(data.size, 0);
});

test('sign-out ends the activity', async () => {
  const { coordinator, calls } = setup();
  await coordinator.upsert(entry({ timer: record() }));
  coordinator.setScope(null);
  await coordinator.reconcile();
  assert.equal(calls.at(-1), 'end:none');
});

// Final review findings
const DAY = 24 * 60 * 60 * 1000;

test('review C1: an old stored timer never comes back as a ghost activity', async () => {
  const { coordinator, calls, data, setNow } = setup(61000 + 3 * DAY);
  data.set(cookTimerKey('scope', 'x'), JSON.stringify(record({ recipeId: 'x', recipeName: 'X' })));
  data.set(cookTimerKey('scope', 'p'), JSON.stringify(record({ recipeId: 'p', recipeName: 'P', status: 'paused', deadline: null, remainingMs: 30000 })));
  await coordinator.reconcile();
  setNow(61000 + 3 * DAY + 10);
  await coordinator.upsert(entry({ instanceId: 'i-y', recipeId: 'y', recipeName: 'Y' }));
  await coordinator.upsert(entry({ instanceId: 'i-y', recipeId: 'y', recipeName: 'Y', cookModeOpen: false }));
  assert.equal(calls.filter(call => call.includes(':X:') || call.includes(':P:')).length, 0, calls.join(' '));
  assert.equal(data.size, 0);
});

test('review C1: an orphan that expires during the session is dropped', async () => {
  const { coordinator, calls, setNow } = setup();
  await coordinator.upsert(entry({ cookModeOpen: false, timer: record() }));
  await coordinator.remove('i-a', false);
  setNow(61000 + 2 * 60 * 60 * 1000);
  await coordinator.upsert(entry({ instanceId: 'i-y', recipeId: 'y', recipeName: 'Y', cookModeOpen: false }));
  assert.equal(calls.at(-1), 'end:none');
});

test('review I2: a finished newer timer gives way to an older running one', async () => {
  const { coordinator, calls } = setup();
  await coordinator.upsert(entry({ cookModeOpen: false, timer: record() }));
  const b = (timer: CookTimerRecord) => entry({ instanceId: 'i-b', recipeId: 'b', recipeName: 'B', cookModeOpen: false, touchedAt: 2000, timer });
  await coordinator.upsert(b(record({ recipeId: 'b', recipeName: 'B', deadline: 40000, touchedAt: 2000 })));
  await coordinator.upsert(b(record({ recipeId: 'b', recipeName: 'B', status: 'finished', deadline: null, remainingMs: 0, finishedAt: 40000, touchedAt: 2000 })));
  assert.equal(calls.at(-1), 'show:A:running');
});

test('review I1: a second screen of the same recipe neither adopts nor cancels the running timer', async () => {
  const { coordinator, calls, data } = setup(30000);
  await coordinator.upsert(entry({ timer: record() }));
  assert.equal(await coordinator.stored('a'), null);
  await coordinator.upsert(entry({ instanceId: 'i-a2', cookModeOpen: false }));
  await coordinator.upsert(entry({ instanceId: 'i-a2', cookModeOpen: true }));
  await coordinator.remove('i-a2', true);
  assert.equal(count(calls, 'cancel'), 0);
  assert.equal(data.size, 1);
});

test('review: a failed storage write still cancels the alarm on pause', async () => {
  const { coordinator, calls } = setup();
  await coordinator.upsert(entry({ timer: record() }));
  const broken = new CookActivityCoordinator({
    host: { async show() {}, async end() {}, async adopt() { return false; } },
    alarm: { async schedule(id, at) { calls.push(`schedule:${id}:${at}`); }, async cancel(id) { calls.push(`cancel:${id}`); } },
    storage: { async get() { return null; }, async set() { throw new Error('disk full'); }, async remove() { throw new Error('disk full'); }, async keys() { return []; } },
    now: () => 1000, copy: () => copy,
  });
  broken.setScope('scope');
  await broken.upsert(entry({ timer: record() })).catch(() => undefined);
  await broken.upsert(entry({ timer: record({ status: 'paused', deadline: null, remainingMs: 30000 }) })).catch(() => undefined);
  assert.equal(calls.filter(call => call === 'schedule:cook-timer-alarm-a:61000').length, 2);
  assert.ok(calls.at(-1) === 'cancel:cook-timer-alarm-a', calls.join(' '));
});

const done = (patch: Partial<CookTimerRecord> = {}) => record({ status: 'finished', deadline: null, remainingMs: 0, finishedAt: 61000, ...patch });

test('dismissing a finished timer from the activity resets its screen and removes the activity', async () => {
  const { coordinator, calls } = setup();
  const resets: string[] = [];
  const stop = coordinator.onDismiss('i-a', () => resets.push('i-a'));
  await coordinator.upsert(entry({ cookModeOpen: false, timer: done() }));
  await coordinator.dismissFinished();
  assert.deepEqual(resets, ['i-a']);
  assert.equal(calls.at(-1), 'end:none');
  stop();
  await coordinator.dismissFinished();
  assert.deepEqual(resets, ['i-a']);
});

test('a timer that ran out while the screen was gone is dropped by the dismiss, never brought back', async () => {
  const { coordinator, calls, data } = setup(70000);
  data.set(cookTimerKey('scope', 'a'), JSON.stringify(record()));
  await coordinator.reconcile();
  await coordinator.dismissFinished();
  assert.equal(data.size, 0);
  assert.equal(calls.at(-1), 'end:none');
});

test('the dismiss never touches a running timer: the activity keeps showing it', async () => {
  const { coordinator, calls } = setup();
  const resets: string[] = [];
  coordinator.onDismiss('i-b', () => resets.push('i-b'));
  await coordinator.upsert(entry({ instanceId: 'i-b', recipeId: 'b', recipeName: 'B', cookModeOpen: false, timer: record({ recipeId: 'b' }) }));
  await coordinator.dismissFinished();
  assert.deepEqual(resets, []);
  assert.equal(calls.at(-1), 'show:B:running');
});
