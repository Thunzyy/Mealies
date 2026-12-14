import assert from 'node:assert/strict';
import test from 'node:test';
import {
  countdownSeconds, createCountdown, formatCountdown, msUntilNextSecond, parseTimerDuration,
  pauseCountdown, resetCountdown, resumeCountdown, startCountdown, syncCountdown,
} from '../src/lib/countdown';

test('duration accepts minutes and seconds while rejecting zero, invalid or excessive values', () => {
  assert.equal(parseTimerDuration('5', '30'), 330);
  assert.equal(parseTimerDuration('', '1'), 1);
  assert.equal(parseTimerDuration(' 2 ', ''), 120);
  assert.equal(parseTimerDuration('1440', '00'), 86400);
  for (const [minutes, seconds] of [['', ''], ['0', '0'], ['-1', '00'], ['2.5', '0'], ['5', '60'], ['1440', '1'], ['abc', '0'], ['Infinity', '0'], ['1', '1e1']]) {
    assert.equal(parseTimerDuration(minutes, seconds), null, `${minutes}:${seconds}`);
  }
});

test('countdown uses elapsed time rather than the number of timer callbacks', () => {
  const started = startCountdown(createCountdown(), 60, 1000);
  const delayed = syncCountdown(started, 41500);
  assert.equal(delayed.remainingMs, 19500);
  assert.equal(countdownSeconds(delayed), 20);
  assert.equal(delayed.deadline, 61000);
});

test('pause retains fractional remaining time and resume excludes the paused duration', () => {
  const started = startCountdown(createCountdown(), 10, 1000);
  const paused = pauseCountdown(started, 4250);
  assert.equal(paused.status, 'paused');
  assert.equal(paused.remainingMs, 6750);
  assert.equal(paused.deadline, null);
  assert.equal(syncCountdown(paused, 100000), paused);
  const resumed = resumeCountdown(paused, 100000);
  assert.equal(resumed.deadline, 106750);
  assert.equal(syncCountdown(resumed, 106749).status, 'running');
  assert.equal(syncCountdown(resumed, 106750).status, 'finished');
});

test('resuming after suspension catches an elapsed deadline and completes exactly once', () => {
  const started = startCountdown(createCountdown(), 10, 0);
  const finished = syncCountdown(started, 300000);
  assert.equal(finished.status, 'finished');
  assert.equal(finished.remainingMs, 0);
  assert.equal(finished.completionId, 1);
  assert.equal(syncCountdown(finished, 600000), finished);
  assert.equal(pauseCountdown(finished, 600000), finished);
  assert.equal(resumeCountdown(finished, 600000), finished);
});

test('double start or resume cannot extend a running timer', () => {
  const started = startCountdown(createCountdown(), 10, 0);
  assert.equal(startCountdown(started, 60, 3000), started);
  assert.equal(resumeCountdown(started, 3000), started);
  const paused = pauseCountdown(started, 3000);
  assert.equal(startCountdown(paused, 60, 10000), paused);
});

test('pausing after expiration completes instead of leaving a zero-second paused timer', () => {
  const result = pauseCountdown(startCountdown(createCountdown(), 1, 0), 1001);
  assert.equal(result.status, 'finished');
  assert.equal(result.completionId, 1);
});

test('reset cancels a running deadline without firing completion and allows a new duration', () => {
  const started = startCountdown(createCountdown(), 60, 1000);
  const reset = resetCountdown(syncCountdown(started, 21000));
  assert.equal(reset.status, 'idle');
  assert.equal(reset.remainingMs, 60000);
  assert.equal(reset.deadline, null);
  assert.equal(syncCountdown(reset, 100000).completionId, 0);
  const restarted = startCountdown(reset, 2, 100000);
  assert.equal(restarted.durationMs, 2000);
  assert.equal(syncCountdown(restarted, 102000).completionId, 1);
});

test('a restarted completed timer gets a distinct completion event', () => {
  const first = syncCountdown(startCountdown(createCountdown(), 1, 0), 1000);
  const second = syncCountdown(startCountdown(first, 1, 5000), 6000);
  assert.equal(first.completionId, 1);
  assert.equal(second.completionId, 2);
});

test('invalid durations and timestamps cannot create corrupt running state', () => {
  for (const value of [0, -1, 0.5, NaN, Infinity, 86401]) assert.throws(() => createCountdown(value), RangeError);
  for (const value of [NaN, Infinity, -1]) assert.throws(() => startCountdown(createCountdown(), 5, value), RangeError);
});

test('display supports seconds, minutes and hours without showing a premature zero', () => {
  assert.equal(formatCountdown(0), '00:00');
  assert.equal(formatCountdown(0.1), '00:01');
  assert.equal(formatCountdown(65), '01:05');
  assert.equal(formatCountdown(3661), '01:01:01');
  assert.equal(formatCountdown(NaN), '00:00');
});

test('the next wake-up lands just after the displayed second changes, never polling between', () => {
  const deadline = 10_000;
  assert.equal(msUntilNextSecond(deadline, 0), 1004, 'Exactly on a second: wait a full second');
  assert.equal(msUntilNextSecond(deadline, 250), 754);
  assert.equal(msUntilNextSecond(deadline, 9_999), 5);
  assert.equal(msUntilNextSecond(deadline, 10_000), 0);
  assert.equal(msUntilNextSecond(deadline, 12_000), 0);
  const state = startCountdown(createCountdown(), 10, 0);
  const now = 250 + msUntilNextSecond(deadline, 250);
  assert.equal(countdownSeconds(syncCountdown(state, now - 5)), 10);
  assert.equal(countdownSeconds(syncCountdown(state, now)), 9);
});
