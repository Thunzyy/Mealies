import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { formatCivilDate } from '../src/lib/civilDate';

function calendarAt(timezone: string, instant: string): string[] {
  const code = `
    import { formatCivilDate, weekBounds } from './src/lib/civilDate.ts';
    const date = new Date(${JSON.stringify(instant)});
    const week = weekBounds(date);
    console.log(JSON.stringify([formatCivilDate(date), week.start, week.end]));
  `;
  return JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code], {
    env: { ...process.env, TZ: timezone }, encoding: 'utf8',
  }));
}

test('Paris Monday at 00:30 stays Monday, not the previous UTC Sunday', () => {
  assert.deepEqual(calendarAt('Europe/Paris', '2026-10-18T22:30:00Z'), ['2026-10-19', '2026-10-19', '2026-10-25']);
});

test('Paris DST changes keep a Monday to Sunday calendar week', () => {
  assert.deepEqual(calendarAt('Europe/Paris', '2026-03-28T23:30:00Z'), ['2026-03-29', '2026-03-23', '2026-03-29']);
  assert.deepEqual(calendarAt('Europe/Paris', '2026-10-25T01:30:00Z'), ['2026-10-25', '2026-10-19', '2026-10-25']);
});

test('western timezones and year boundaries also retain the local day', () => {
  assert.deepEqual(calendarAt('America/Los_Angeles', '2026-10-19T06:30:00Z'), ['2026-10-18', '2026-10-12', '2026-10-18']);
  assert.deepEqual(calendarAt('Pacific/Auckland', '2026-12-31T11:30:00Z'), ['2027-01-01', '2026-12-28', '2027-01-03']);
});

test('invalid civil dates are rejected instead of becoming API date strings', () => {
  assert.throws(() => formatCivilDate(new Date(NaN)), RangeError);
});
