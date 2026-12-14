import assert from 'node:assert/strict';
import test from 'node:test';
import type { ImportReport } from '../src/upstream-import';
import { abortableSleep, bankOrigin, CALL_INTERVAL_MS, RATE_LIMIT_PAUSE_MS, runUpstreamImport, type ImportPacing } from '../web/upstreamImport';

const page = (patch: Partial<ImportReport>): ImportReport => ({ imported: [], present: 0, skipped: [], next: null, stopped: null, ...patch });

/** Fake clock: sleeping advances time instantly; `onSleep` may abort mid-run. */
function pacing(onSleep: (ms: number) => void = () => {}) {
  const controller = new AbortController();
  const slept: number[] = [];
  let clock = 0;
  const value: ImportPacing = {
    signal: controller.signal,
    now: () => clock,
    sleep: async ms => { slept.push(ms); clock += ms; onSleep(ms); },
  };
  return { value, slept, controller, advance: (ms: number) => { clock += ms; } };
}

test('totals accumulate across pages and the cursor is passed along', async () => {
  const pages = [
    page({ imported: ['a', 'b'], present: 1, next: 'b' }),
    page({ imported: ['c'], skipped: [{ id: 'd', reason: 'conflict' }], next: 'd' }),
    page({ present: 2, skipped: [{ id: 'e', reason: 'unavailable' }] }),
  ];
  const cursors: (string | null)[] = [];
  const progress: number[] = [];
  const result = await runUpstreamImport(async after => { cursors.push(after); return pages[cursors.length - 1]; }, total => progress.push(total.imported), pacing().value);
  assert.deepEqual(cursors, [null, 'b', 'd']);
  assert.deepEqual(progress, [2, 3, 3]);
  assert.deepEqual(result, { imported: 3, present: 3, skipped: [{ id: 'd', reason: 'conflict' }, { id: 'e', reason: 'unavailable' }], stopped: null, finished: true, waiting: null });
});

test('calls start at most once every 30 seconds', async () => {
  const fake = pacing();
  const pages = [page({ next: 'a' }), page({ next: 'b' }), page({})];
  let index = 0;
  // The second call takes 12 s, so only the remaining 18 s are waited before the third.
  await runUpstreamImport(async () => { if (index === 1) fake.advance(12_000); return pages[index++]; }, () => {}, fake.value);
  assert.equal(CALL_INTERVAL_MS, 30_000);
  assert.deepEqual(fake.slept, [30_000, 18_000]);
});

test('a rate-limited page waits a minute with a countdown, then resumes from its cursor', async () => {
  const fake = pacing();
  const pages = [page({ imported: ['a'], next: 'a', stopped: 'rate-limited' }), page({ imported: ['b'] })];
  const cursors: (string | null)[] = [];
  const waits: (number | null)[] = [];
  const result = await runUpstreamImport(async after => { cursors.push(after); return pages[cursors.length - 1]; }, total => waits.push(total.waiting), fake.value);
  assert.deepEqual(cursors, [null, 'a']);
  assert.equal(RATE_LIMIT_PAUSE_MS, 60_000);
  assert.equal(fake.slept.reduce((sum, ms) => sum + ms, 0), 60_000);
  assert.deepEqual(waits.filter(value => value !== null), Array.from({ length: 60 }, (_, index) => 60 - index));
  assert.equal(waits.at(-1), null);
  assert.deepEqual(result, { imported: 2, present: 0, skipped: [], stopped: null, finished: true, waiting: null });
});

test('a rate-limited first entry resumes from the start', async () => {
  const cursors: (string | null)[] = [];
  const pages = [page({ stopped: 'rate-limited' }), page({ imported: ['a'] })];
  const result = await runUpstreamImport(async after => { cursors.push(after); return pages[cursors.length - 1]; }, () => {}, pacing().value);
  assert.deepEqual(cursors, [null, null]);
  assert.equal(result.finished, true);
});

test('quota and catalogue-full end the run unfinished', async () => {
  for (const stopped of ['quota', 'catalogue-full'] as const) {
    let calls = 0;
    const result = await runUpstreamImport(async () => { calls++; return page({ imported: ['a'], next: 'a', stopped }); }, () => {}, pacing().value);
    assert.equal(calls, 1);
    assert.deepEqual(result, { imported: 1, present: 0, skipped: [], stopped, finished: false, waiting: null });
  }
});

test('stopping during a call ends the run after that call', async () => {
  const fake = pacing();
  let calls = 0;
  const result = await runUpstreamImport(async () => { calls++; fake.controller.abort(); return page({ imported: ['a'], next: 'a' }); }, () => {}, fake.value);
  assert.equal(calls, 1);
  assert.deepEqual(result, { imported: 1, present: 0, skipped: [], stopped: 'cancelled', finished: false, waiting: null });
});

test('stopping during the rate-limit pause does not resume', async () => {
  const fake = pacing(() => fake.controller.abort());
  let calls = 0;
  const result = await runUpstreamImport(async () => { calls++; return page({ next: 'a', stopped: 'rate-limited' }); }, () => {}, fake.value);
  assert.equal(calls, 1);
  assert.equal(result.stopped, 'cancelled');
  assert.equal(result.waiting, null);
});

test('an empty first page finishes with zero counts', async () => {
  const result = await runUpstreamImport(async () => page({}), () => {}, pacing().value);
  assert.deepEqual(result, { imported: 0, present: 0, skipped: [], stopped: null, finished: true, waiting: null });
});

test('abortableSleep resolves early when the signal aborts', async () => {
  const controller = new AbortController();
  const started = Date.now();
  const sleeping = abortableSleep(60_000, controller.signal);
  controller.abort();
  await sleeping;
  assert.ok(Date.now() - started < 1_000);
  await abortableSleep(60_000, controller.signal);
  await abortableSleep(5, new AbortController().signal);
});

test('bank address is normalized to a bare https origin', () => {
  assert.equal(bankOrigin('https://catalogue.example.org/'), 'https://catalogue.example.org');
  assert.equal(bankOrigin(' catalogue.example.org '), 'https://catalogue.example.org');
  assert.equal(bankOrigin('HTTPS://Bank.Example'), 'https://bank.example');
  assert.equal(bankOrigin('http://bank.example'), null);
  assert.equal(bankOrigin('https://bank.example/catalogue'), null);
  assert.equal(bankOrigin(''), null);
});
