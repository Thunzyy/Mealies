import assert from 'node:assert/strict';
import test from 'node:test';
import { createReviewUsage } from '../src/lib/reviewUsage';

const minute = 60_000;
const hour = 60 * minute;
function setup() {
  let clock = 0;
  let value: string | null = null;
  let calls = 0;
  const create = () => createReviewUsage({
    async getItem() { return value; },
    async setItem(_, saved) { value = saved; },
  }, () => clock);
  let tracker = create();
  tracker.setActive(true);
  return {
    get tracker() { return tracker; },
    get calls() { return calls; },
    get saved() { return JSON.parse(value ?? '{}'); },
    advance(ms: number) { clock += ms; },
    restart() { tracker = create(); tracker.setActive(true); },
    done(safe = () => true, available = async () => true) {
      return tracker.completed(safe, available, async () => { calls++; });
    },
  };
}

test('an hour across launches excludes background time and waits for a successful completion', async () => {
  const app = setup();
  app.advance(25 * minute);
  app.tracker.setActive(true);
  await app.tracker.setActive(false);
  app.advance(24 * hour);
  await app.done();
  app.restart();
  app.advance(35 * minute - 1);
  await app.done();
  assert.equal(app.saved.activeMs, hour - 1);
  assert.equal(app.calls, 0);
  app.advance(1);
  await app.tracker.checkpoint();
  assert.equal(app.calls, 0);
  await Promise.all([app.done(), app.done()]);
  assert.equal(app.calls, 1);
  assert.equal(app.saved.throughMs, hour);
});

test('returning to the foreground starts a fresh interval', async () => {
  const app = setup();
  app.advance(minute);
  app.tracker.setActive(false);
  app.advance(4 * hour);
  app.tracker.setActive(true);
  app.advance(minute);
  await app.done();
  assert.equal(app.saved.activeMs, 2 * minute);
  assert.equal(app.calls, 0);
});

test('unavailable native API, another task or backgrounding during availability check defer the request', async () => {
  const app = setup();
  app.advance(hour);
  await app.done(() => false);
  await app.done(undefined, async () => false);
  await app.done(undefined, async () => {
    app.tracker.setActive(false);
    app.tracker.setActive(true);
    return true;
  });
  assert.equal(app.calls, 0);
  assert.equal(app.saved.throughMs, 0);
  await app.done();
  assert.equal(app.calls, 1);
});

test('1, 10 and 50 cumulative hours each allow one request, including across restarts', async () => {
  const app = setup();
  for (const [index, hours] of [1, 9, 40].entries()) {
    app.advance(hours * hour - 1);
    await app.done();
    assert.equal(app.calls, index);
    app.advance(1);
    await app.done();
    app.restart();
    await app.done();
    assert.equal(app.calls, index + 1);
  }
  app.advance(100 * hour);
  await app.done();
  assert.equal(app.calls, 3);
});

test('passing two milestones without a suitable moment does not queue a backlog', async () => {
  const app = setup();
  app.advance(12 * hour);
  await app.done();
  await app.done();
  assert.equal(app.calls, 1);
  app.advance(38 * hour);
  await app.done();
  assert.equal(app.calls, 2);
});

test('a manual visit after the first request stops both later requests', async () => {
  const app = setup();
  app.advance(hour);
  await app.done();
  await app.tracker.manualReview();
  app.restart();
  for (const hours of [9, 40]) {
    app.advance(hours * hour);
    await app.done();
  }
  assert.equal(app.calls, 1);
});

test('opening the store from Settings opts out of automatic requests even before one hour', async () => {
  const app = setup();
  await app.tracker.manualReview();
  app.restart();
  app.advance(hour);
  await app.done();
  assert.equal(app.calls, 0);
});

test('a storage failure cannot cause repeated prompts or reject the completed activity', async () => {
  const usage = createReviewUsage({
    async getItem() { return JSON.stringify({ activeMs: hour, throughMs: 0 }); },
    async setItem() { throw new Error('disk full'); },
  });
  usage.setActive(true);
  let called = false;
  await usage.completed(() => true, async () => true, async () => { called = true; });
  assert.equal(called, false);
});
