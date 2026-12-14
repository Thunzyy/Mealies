import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { formatCivilDate } from '../src/lib/civilDate';
import { addCalendarDays, calendarDay, mondayOfCalendarWeek, weekCalendarDays } from '../src/lib/mealPlanCalendar';

test('calendar normalization returns a copy at noon without altering the selected date', () => {
  const original = new Date(2026, 9, 20, 0, 25, 38, 12);
  const normalized = calendarDay(original);
  assert.notEqual(normalized, original);
  assert.equal(formatCivilDate(normalized), '2026-10-20');
  assert.deepEqual([normalized.getHours(), normalized.getMinutes(), normalized.getSeconds(), normalized.getMilliseconds()], [12, 0, 0, 0]);
  assert.equal(original.getHours(), 0);
  assert.equal(original.getMilliseconds(), 12);
});

test('all days select the same Monday and generate seven independent dates', () => {
  const monday = new Date(2026, 9, 19, 23);
  const expected = ['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25'];
  for (let offset = 0; offset < 7; offset++) {
    const selected = addCalendarDays(monday, offset);
    assert.equal(formatCivilDate(mondayOfCalendarWeek(selected)), expected[0]);
    const days = weekCalendarDays(selected);
    assert.deepEqual(days.map(formatCivilDate), expected);
    assert.ok(days.every(day => day.getHours() === 12));
    days[0].setDate(1);
    assert.equal(formatCivilDate(days[1]), '2026-10-20');
  }
  assert.equal(monday.getHours(), 23);
});

test('week navigation crosses month, year and leap-day boundaries in both directions', () => {
  assert.deepEqual(weekCalendarDays(new Date(2027, 0, 1)).map(formatCivilDate), [
    '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03',
  ]);
  assert.equal(formatCivilDate(addCalendarDays(new Date(2027, 0, 1), -7)), '2026-12-25');
  assert.equal(formatCivilDate(addCalendarDays(new Date(2026, 11, 31), 1)), '2027-01-01');
  assert.equal(formatCivilDate(addCalendarDays(new Date(2028, 1, 28), 1)), '2028-02-29');
  assert.equal(formatCivilDate(addCalendarDays(new Date(2028, 2, 1), -1)), '2028-02-29');
});

function datesAcrossDst(timezone: string, year: number, month: number, day: number): { dates: string[]; hours: number[]; elapsed: number } {
  const code = `
    import { formatCivilDate } from './src/lib/civilDate.ts';
    import { addCalendarDays, weekCalendarDays } from './src/lib/mealPlanCalendar.ts';
    const selected = new Date(${year}, ${month}, ${day}, 0, 30);
    const dates = weekCalendarDays(selected);
    const nextWeek = addCalendarDays(dates[0], 7);
    console.log(JSON.stringify({ dates: dates.map(formatCivilDate), hours: dates.map(date => date.getHours()), elapsed: (nextWeek.getTime() - dates[0].getTime()) / 3600000 }));
  `;
  return JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code], {
    env: { ...process.env, TZ: timezone }, encoding: 'utf8',
  }));
}

test('Paris spring and autumn DST keep seven local calendar days and a correct next Monday', () => {
  const spring = datesAcrossDst('Europe/Paris', 2026, 2, 29);
  assert.deepEqual(spring.dates, ['2026-03-23', '2026-03-24', '2026-03-25', '2026-03-26', '2026-03-27', '2026-03-28', '2026-03-29']);
  assert.deepEqual(spring.hours, [12, 12, 12, 12, 12, 12, 12]);
  assert.equal(spring.elapsed, 167, 'A calendar week across spring DST is not exactly 168 hours');
  const autumn = datesAcrossDst('Europe/Paris', 2026, 9, 25);
  assert.deepEqual(autumn.dates, ['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25']);
  assert.deepEqual(autumn.hours, [12, 12, 12, 12, 12, 12, 12]);
  assert.equal(autumn.elapsed, 169);
});

test('western and southern DST transitions preserve the local date and noon', () => {
  for (const [timezone, year, month, day, expectedStart, expectedEnd, elapsed] of [
    ['America/Los_Angeles', 2026, 2, 8, '2026-03-02', '2026-03-08', 167],
    ['Pacific/Auckland', 2026, 3, 5, '2026-03-30', '2026-04-05', 169],
  ] as const) {
    const result = datesAcrossDst(timezone, year, month, day);
    assert.equal(result.dates[0], expectedStart);
    assert.equal(result.dates[6], expectedEnd);
    assert.deepEqual(result.hours, [12, 12, 12, 12, 12, 12, 12]);
    assert.equal(result.elapsed, elapsed);
  }
});

test('invalid dates or fractional day offsets fail before producing planning dates', () => {
  assert.throws(() => calendarDay(new Date(NaN)), RangeError);
  assert.throws(() => mondayOfCalendarWeek(new Date(NaN)), RangeError);
  assert.throws(() => weekCalendarDays(new Date(NaN)), RangeError);
  assert.throws(() => addCalendarDays(new Date(), 0.5), RangeError);
  assert.throws(() => addCalendarDays(new Date(), Infinity), RangeError);
});
