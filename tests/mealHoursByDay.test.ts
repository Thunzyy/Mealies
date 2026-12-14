import test from 'node:test';
import Module from 'node:module';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  isDayMealHour, mealHourFor, mealHoursFor, resetDayMealHours, weekdayOfDate, withMealHour,
} from '../src/lib/notifications/mealHours';
import { DEFAULT_NOTIFICATION_PREFERENCES, readNotificationPreferences, type NotificationPreferences } from '../src/lib/notifications/preferences';
import type * as Reminders from '../src/lib/notifications/mealReminders';
import type { MealPlanEntry } from '../src/types';

// timeEstimate pulls i18n (React Native); the schedule maths under test never translate.
const i18nPath = require.resolve('../src/i18n');
const i18nStub = new Module(i18nPath);
i18nStub.filename = i18nPath;
i18nStub.loaded = true;
i18nStub.exports = { __esModule: true, default: { t: () => '' } };
require.cache[i18nPath] = i18nStub;
const { mealReminderSchedule }: typeof Reminders = require('../src/lib/notifications/mealReminders');

const SUNDAY = 1;
const MONDAY = 2;
const base: NotificationPreferences = { ...DEFAULT_NOTIFICATION_PREFERENCES, mealReminder: true, mealLead: 'onTime' };

test('civil dates map to expo weekdays, Sunday being 1', () => {
  assert.equal(weekdayOfDate('2026-12-06'), SUNDAY);
  assert.equal(weekdayOfDate('2026-12-07'), MONDAY);
  assert.equal(weekdayOfDate('2026-12-12'), 7);
  // A DST change (last Sunday of March in Europe) keeps the calendar day.
  assert.equal(weekdayOfDate('2027-03-28'), SUNDAY);
  assert.equal(weekdayOfDate('not-a-date'), undefined);
});

test('every day uses the usual hours until one is overridden', () => {
  assert.equal(mealHourFor(base, 'lunch', MONDAY), '12:30');
  const prefs = withMealHour(base, 'lunch', '13:30', SUNDAY);
  assert.equal(mealHourFor(prefs, 'lunch', SUNDAY), '13:30');
  assert.equal(mealHourFor(prefs, 'lunch', MONDAY), '12:30');
  assert.equal(mealHourFor(prefs, 'dinner', SUNDAY), '19:30');
  assert.deepEqual(mealHoursFor(prefs, SUNDAY), { breakfast: '08:00', lunch: '13:30', dinner: '19:30', snack: '16:00' });
  assert.equal(isDayMealHour(prefs, 'lunch', SUNDAY), true);
  assert.equal(isDayMealHour(prefs, 'lunch', MONDAY), false);
  assert.deepEqual(base.mealHoursByDay, {}, 'the input is never mutated');
});

test('changing the usual hour keeps the days that have their own', () => {
  const sunday = withMealHour(base, 'lunch', '13:30', SUNDAY);
  const prefs = withMealHour(sunday, 'lunch', '12:00');
  assert.equal(prefs.mealHours.lunch, '12:00');
  assert.equal(mealHourFor(prefs, 'lunch', MONDAY), '12:00');
  assert.equal(mealHourFor(prefs, 'lunch', SUNDAY), '13:30');
});

test('a day set back to the usual hour, or reset, stops being an exception', () => {
  const sunday = withMealHour(withMealHour(base, 'lunch', '13:30', SUNDAY), 'dinner', '20:00', SUNDAY);
  const back = withMealHour(sunday, 'lunch', '12:30', SUNDAY);
  assert.deepEqual(back.mealHoursByDay, { [SUNDAY]: { dinner: '20:00' } });
  assert.deepEqual(withMealHour(back, 'dinner', '19:30', SUNDAY).mealHoursByDay, {});
  assert.deepEqual(resetDayMealHours(sunday, SUNDAY).mealHoursByDay, {});
  assert.equal(resetDayMealHours(sunday, MONDAY).mealHoursByDay, sunday.mealHoursByDay);
});

test('invalid hours are refused instead of stored', () => {
  assert.throws(() => withMealHour(base, 'lunch', '12:10', SUNDAY), RangeError);
  assert.throws(() => withMealHour(base, 'lunch', '25:00'), RangeError);
});

test('settings saved before per-day hours migrate without loss', () => {
  const stored = { mealReminder: true, mealHours: { breakfast: '07:45', lunch: '13:00', dinner: '20:15' }, mealLead: 'recipe',
    planningReminder: true, planningDay: 2, planningTime: '17:30' };
  const prefs = readNotificationPreferences(JSON.stringify(stored));
  const migrated = { ...stored.mealHours, snack: '16:00' };
  assert.deepEqual(prefs, { ...stored, mealHours: migrated, mealHoursByDay: {} });
  for (const day of [1, 2, 3, 4, 5, 6, 7] as const) assert.deepEqual(mealHoursFor(prefs, day), migrated);
});

test('per-day hours survive a round trip and bad entries are dropped one by one', () => {
  const saved = withMealHour(withMealHour(base, 'lunch', '13:30', SUNDAY), 'breakfast', '07:00', MONDAY);
  assert.deepEqual(readNotificationPreferences(JSON.stringify(saved)), saved);
  const prefs = readNotificationPreferences(JSON.stringify({
    ...base,
    mealHoursByDay: { 1: { lunch: '13:30', dinner: '25:00', snack: '16:15' }, 8: { lunch: '11:00' }, x: 3, 2: 'bogus', 3: { lunch: '12:30' } },
  }));
  assert.deepEqual(prefs.mealHoursByDay, { 1: { lunch: '13:30', snack: '16:15' } });
  assert.deepEqual(readNotificationPreferences(JSON.stringify({ ...base, mealHoursByDay: [1, 2] })).mealHoursByDay, {});
});

test('reminders use the hour of the meal day', () => {
  const now = new Date(2026, 11, 5, 10, 0); // Saturday
  const prefs = withMealHour(base, 'lunch', '13:30', SUNDAY);
  let id = 1;
  const lunch = (date: string): MealPlanEntry => ({ id: id++, groupId: 'g', householdId: 'h', userId: 'u', date, entryType: 'lunch', title: 'Rôti' });
  const reminders = mealReminderSchedule([lunch('2026-12-06'), lunch('2026-12-07')], prefs, now);
  assert.deepEqual(reminders.map(item => [item.id, item.mealTime, item.fireAt]), [
    ['mealie.reminder.meal.2026-12-06.lunch', '13:30', new Date(2026, 11, 6, 13, 30)],
    ['mealie.reminder.meal.2026-12-07.lunch', '12:30', new Date(2026, 11, 7, 12, 30)],
  ]);
});

test('the hours editor offers every day and a way back to the usual hours', () => {
  const editor = readFileSync('src/components/MealHoursEditor.tsx', 'utf8');
  assert.match(editor, /WEEK_ORDER\.map/);
  assert.match(editor, /<MealTimeStepper /);
  assert.match(editor, /onResetDay/);
  assert.doesNotMatch(editor, /from 'react-native'[^;]*\bAlert\b/);
  for (const file of ['src/components/MealHoursDialog.tsx', 'src/components/settings/NotificationSettings.tsx']) {
    assert.match(readFileSync(file, 'utf8'), /<MealHoursEditor /, file);
  }
  for (const lang of ['fr', 'en', 'de', 'es', 'pt']) {
    const section = JSON.parse(readFileSync(`src/i18n/locales/${lang}.json`, 'utf8')).mealPlan;
    for (const key of ['hoursDay', 'everyDay', 'usualHour', 'resetDay']) {
      assert.ok(section[key], `${lang}.mealPlan.${key}`);
    }
  }
});

test('the planning hours window: a small card for one meal, a card for a day, a page for every day', () => {
  const dialog = readFileSync('src/components/MealHoursDialog.tsx', 'utf8');
  assert.match(dialog, /<AppSheet visible busy=\{saving\} /);
  assert.match(dialog, /fixedDay=\{initialDay !== undefined\}/);
  assert.doesNotMatch(dialog, /mealHoursHint/);
  const editor = readFileSync('src/components/MealHoursEditor.tsx', 'utf8');
  assert.match(editor, /label: dayName\(item\) \}/);
  assert.match(editor, /\{!meal && !fixedDay && <HouseholdChoice .* chevron=\{false\} \/>\}/);
  assert.match(editor, /MEAL_REMINDER_TYPES\.filter\(type => !meal \|\| type === meal\)/);
  assert.match(editor, /!meal && day !== undefined && hasDayMealHours/);
  assert.doesNotMatch(editor, /dayHint|everyDayHint|customDay|showAllHours/);
});

test('a tapped meal hour edits that meal alone; a tapped day name edits all its meals', () => {
  const meals = readFileSync('src/components/PlanningDayMeals.tsx', 'utf8');
  assert.match(meals, /onPress=\{\(\) => onEditHours\(reminder\)/);
  const screen = readFileSync('src/screens/MealPlanScreen.tsx', 'utf8');
  assert.match(screen, /onEditHours=\{meal => setShowHours\(\{ day: weekdayOfDate\(date\), meal \}\)\}/);
  assert.match(screen, /onTitlePress=\{\(\) => setShowHours\(\{ day: weekdayOfDate\(date\) \}\)\} titleActionLabel=\{t\('mealPlan\.editDayHours', \{ day: fullDate \}\)\}/);
  assert.match(screen, /meal=\{showHours\.meal\}/);
  const card = readFileSync('src/components/norish/DayCard.tsx', 'utf8');
  assert.match(readFileSync('src/components/PlanningDayCard.tsx', 'utf8'), /onTitlePress=\{onTitlePress\} titleActionLabel=\{titleActionLabel\}/);
  assert.match(card, /onPress \? <TouchableOpacity accessibilityRole="button"/);
  assert.match(card, /pressable: \{ minHeight: layout\.touchTarget/);
  for (const lang of ['fr', 'en', 'de', 'es', 'pt']) {
    const section = JSON.parse(readFileSync(`src/i18n/locales/${lang}.json`, 'utf8')).mealPlan;
    assert.ok(section.editDayHours?.includes('{{day}}'), lang);
    assert.equal(section.showAllHours, undefined, lang);
  }
});

test('a time picked on the wheel is stored as the nearest quarter hour within 05:00-23:45', async () => {
  const { mealTimeFromClock } = await import('../src/lib/notifications/preferences');
  assert.equal(mealTimeFromClock(12, 30), '12:30');
  assert.equal(mealTimeFromClock(12, 7), '12:00');
  assert.equal(mealTimeFromClock(12, 8), '12:15');
  assert.equal(mealTimeFromClock(7, 53), '08:00');
  assert.equal(mealTimeFromClock(3, 0), '05:00');
  assert.equal(mealTimeFromClock(23, 59), '23:45');
});

test('the wheel offers hours 05-23 and quarter hours, and reads stored times back', async () => {
  const { MEAL_TIME_HOURS, MEAL_TIME_MINUTES, mealTimeParts, mealTimeFromClock } = await import('../src/lib/notifications/preferences');
  assert.equal(MEAL_TIME_HOURS[0], 5);
  assert.equal(MEAL_TIME_HOURS.at(-1), 23);
  assert.equal(MEAL_TIME_HOURS.length, 19);
  assert.deepEqual(MEAL_TIME_MINUTES, [0, 15, 30, 45]);
  assert.deepEqual(mealTimeParts('07:45'), { hour: 7, minute: 45 });
  // Every wheel position is a valid stored time.
  for (const hour of MEAL_TIME_HOURS) for (const minute of MEAL_TIME_MINUTES) {
    assert.deepEqual(mealTimeParts(mealTimeFromClock(hour, minute)), { hour, minute });
  }
});

test('one themed time wheel serves iOS and Android, without the system picker', () => {
  const wheel = readFileSync('src/components/TimeWheel.tsx', 'utf8');
  assert.match(wheel, /snapToInterval=\{ROW\}/);
  assert.match(wheel, /onMomentumScrollEnd=\{settle\}/);
  assert.match(wheel, /accessibilityRole="adjustable"/);
  assert.match(wheel, /onAccessibilityAction=/);
  assert.match(wheel, /nestedScrollEnabled/);
  assert.match(wheel, /animated: !reducedMotion/);
  assert.match(wheel, /const ROW = 48;/);
  assert.doesNotMatch(wheel, /Platform\.OS/);
  for (const file of ['src/components/MealTimeStepper.tsx', 'src/components/MealHourCard.tsx']) {
    const source = readFileSync(file, 'utf8');
    assert.match(source, /<TimeWheel time=\{draft\} onChange=\{setDraft\} \/>/, file);
    assert.doesNotMatch(source, /datetimepicker|DateTimePicker|Platform\.OS/, file);
  }
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.equal(pkg.dependencies['@react-native-community/datetimepicker'], undefined);
  for (const lang of ['fr', 'en', 'de', 'es', 'pt']) {
    const section = JSON.parse(readFileSync(`src/i18n/locales/${lang}.json`, 'utf8')).mealPlan;
    assert.ok(section.wheelHours && section.wheelMinutes && section.chooseHour?.includes('{{meal}}'), lang);
  }
});

test('Settings opens the meal times page; the day name stays on the left', () => {
  const settings = readFileSync('src/screens/SettingsScreen.tsx', 'utf8');
  assert.match(settings, /<SettingsRow label=\{t\('mealPlan\.mealHours'\)\} icon="clock"/);
  assert.match(settings, /showMealHours && <MealHoursSettings /);
  const page = readFileSync('src/components/settings/MealHoursSettings.tsx', 'utf8');
  assert.match(page, /useMealHours\(\)/);
  assert.match(page, /<MealHoursDialog hours=\{hours\}/);
  // Norish's day title: name and date on one baseline row, the pressable one centred in its touch target.
  const card = readFileSync('src/components/norish/DayCard.tsx', 'utf8');
  assert.match(card, /titleRow: \{[^}]*alignItems: 'baseline'/);
  assert.match(card, /pressable: \{ minHeight: layout\.touchTarget, alignItems: 'center' \}/);
});

test('one tapped hour opens a sheet and only confirmation can save the wheel', () => {
  const dialog = readFileSync('src/components/MealHoursDialog.tsx', 'utf8');
  assert.match(dialog, /if \(meal && initialDay !== undefined\) \{\s*return <MealHourCard /);
  const card = readFileSync('src/components/MealHourCard.tsx', 'utf8');
  assert.match(card, /<AppSheet visible/);
  assert.match(card, /onClose=\{onClose\} confirm=\{\{.*onPress: confirm/);
  assert.match(card, /draft === current \|\| await onChange\(meal, draft, day\)/);
  assert.doesNotMatch(card, /AppModal|anchor/);
});

test('day rows show only the hour; one wheel is open at once and OK or Cancel close it', () => {
  const editor = readFileSync('src/components/MealHoursEditor.tsx', 'utf8');
  assert.match(editor, /const \[openWheel, setOpenWheel\] = useState<MealReminderType>\(\);/);
  assert.match(editor, /open=\{openWheel === type\} onOpenChange=\{open => setOpenWheel\(open \? type : undefined\)\}/);
  assert.match(editor, /onChange=\{value => \{ setOpenWheel\(undefined\); setSelected\(value\); \}\}/);
  const row = readFileSync('src/components/MealTimeStepper.tsx', 'utf8');
  assert.match(row, /\{open && <AppSheet visible title=\{meal\}/);
  assert.match(row, /draft === time \|\| await onChange\(draft\) !== false/);
  assert.match(row, /onClose=\{\(\) => onOpenChange\(false\)\}/);
  assert.match(row, /minHeight: layout\.touchTarget/);
  assert.doesNotMatch(row, /icon="minus"|icon="plus"|stepMealTime/);
});

test('wheel columns loop like the iOS picker: past the last value comes the first, both ways', async () => {
  const { WHEEL_CYCLES, wheelCenterRow, wheelValueIndex } = await import('../src/lib/timeWheel');
  const minutes = 4;
  assert.equal(wheelValueIndex(wheelCenterRow(3, minutes) + 1, minutes), 0); // 45 → 00
  assert.equal(wheelValueIndex(wheelCenterRow(0, minutes) - 1, minutes), 3); // 00 → 45
  assert.equal(wheelValueIndex(-1, minutes), 3);
  assert.equal(wheelValueIndex(-5, minutes), 3);
  const hours = 19;
  assert.equal(wheelValueIndex(wheelCenterRow(18, hours) + 1, hours), 0); // 23 → 05
  assert.equal(wheelValueIndex(wheelCenterRow(0, hours) - 1, hours), 18); // 05 → 23
  // The middle copy leaves whole cycles on both sides to scroll into before recentering.
  const center = wheelCenterRow(0, hours);
  assert.ok(center >= hours * 2 && WHEEL_CYCLES * hours - center >= hours * 2);
  const wheel = readFileSync('src/components/TimeWheel.tsx', 'utf8');
  assert.match(wheel, /Array\.from\(\{ length: WHEEL_CYCLES \* length \}/);
  assert.match(wheel, /if \(stopped !== centered\) scroll\.current\?\.scrollTo\(\{ y: centered \* ROW, animated: false \}\);/);
});
