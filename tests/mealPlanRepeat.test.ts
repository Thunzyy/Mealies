import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultRepeat, repeatDates, type RepeatPlan } from '../src/lib/mealPlanRepeat';

const plan = (changes: Partial<RepeatPlan>): RepeatPlan => ({ ...defaultRepeat('2026-12-01'), ...changes });

test('once writes only the chosen day', () => {
  assert.deepEqual(repeatDates('2026-12-01', defaultRepeat('2026-12-01')), ['2026-12-01']);
});

test('every day covers whole weeks from the chosen day, inclusive', () => {
  const dates = repeatDates('2026-12-01', plan({ frequency: 'daily', weeks: 1 }));
  assert.deepEqual(dates, ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07']);
  assert.equal(repeatDates('2026-12-01', plan({ frequency: 'daily', weeks: 4 })).length, 28);
});

test('chosen weekdays keep only those days and start on the chosen day', () => {
  // 2026-12-01 is a Tuesday; Monday = 1, Wednesday = 3, Sunday = 0.
  const dates = repeatDates('2026-12-01', plan({ frequency: 'days', weekdays: [1, 3, 0], weeks: 2 }));
  assert.deepEqual(dates, ['2026-12-02', '2026-12-06', '2026-12-07', '2026-12-09', '2026-12-13', '2026-12-14']);
  assert.deepEqual(repeatDates('2026-12-01', plan({ frequency: 'days', weekdays: [] })), []);
});

test('the default plan selects the start weekday for custom days', () => {
  assert.deepEqual(defaultRepeat('2026-12-01'), { frequency: 'once', weekdays: [2], weeks: 1 });
});

test('dates follow the civil calendar across a daylight saving change', () => {
  const dates = repeatDates('2026-10-24', plan({ frequency: 'daily', weeks: 1 }));
  assert.deepEqual(dates, ['2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30']);
});
