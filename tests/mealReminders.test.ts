import test from 'node:test';
import Module from 'node:module';
import assert from 'node:assert/strict';
import { DEFAULT_NOTIFICATION_PREFERENCES, type MealLead } from '../src/lib/notifications/preferences';
import type * as Reminders from '../src/lib/notifications/mealReminders';
import type { MealPlanEntry, RecipeSummary } from '../src/types';

// timeEstimate pulls i18n (React Native); the duration maths under test never translate.
const i18nPath = require.resolve('../src/i18n');
const i18nStub = new Module(i18nPath);
i18nStub.filename = i18nPath;
i18nStub.loaded = true;
i18nStub.exports = { __esModule: true, default: { t: () => '' } };
require.cache[i18nPath] = i18nStub;
const { mealReminderSchedule, mealReminderText, reminderRange }: typeof Reminders = require('../src/lib/notifications/mealReminders');

const now = new Date(2026, 11, 1, 10, 0);
const prefs = (mealLead: MealLead) => ({ ...DEFAULT_NOTIFICATION_PREFERENCES, mealReminder: true, mealLead });
let nextId = 1;
const entry = (over: Partial<MealPlanEntry>): MealPlanEntry => ({
  id: nextId++, groupId: 'g', householdId: 'h', userId: 'u', date: '2026-12-02', entryType: 'dinner', ...over,
});
const recipe = (name: string, totalTime?: string): RecipeSummary => ({
  id: name, userId: 'u', groupId: 'g', name, slug: name, totalTime, tags: [], recipeCategory: [],
});
const dinner = (name = 'Lasagnes', totalTime?: string) => entry({ recipe: recipe(name, totalTime) });
const at = (h: number, m: number) => new Date(2026, 11, 2, h, m);

test('a meal reminder uses the first recipe with a photo, never a free note as an image URL', () => {
  const withImage = entry({ recipe: { ...recipe('Soupe'), image: 'version' } });
  const [reminder] = mealReminderSchedule([dinner(), withImage], prefs('early'), now);
  assert.deepEqual(reminder.photo, { id: 'Soupe', version: 'version' });
  assert.equal(mealReminderSchedule([entry({ title: 'Milk' })], prefs('early'), now)[0].photo, undefined);
});

test('early lead fires 15 minutes before the meal time', () => {
  const [reminder] = mealReminderSchedule([dinner()], prefs('early'), now);
  assert.deepEqual(reminder.fireAt, at(19, 15));
  assert.equal(reminder.mealTime, '19:30');
  assert.equal(reminder.id, 'mealie.reminder.meal.2026-12-02.dinner');
});

test('on time fires at the meal time', () => {
  assert.deepEqual(mealReminderSchedule([dinner()], prefs('onTime'), now)[0].fireAt, at(19, 30));
});

test('recipe lead subtracts the recipe duration', () => {
  const [reminder] = mealReminderSchedule([dinner('Lasagnes', '45 min')], prefs('recipe'), now);
  assert.deepEqual(reminder.fireAt, at(18, 45));
  assert.equal(reminder.minutes, 45);
  assert.equal(reminder.lead, 'recipe');
});

test('recipe lead without a duration falls back to early', () => {
  const [reminder] = mealReminderSchedule([dinner()], prefs('recipe'), now);
  assert.deepEqual(reminder.fireAt, at(19, 15));
  assert.equal(reminder.lead, 'early');
  assert.equal(reminder.minutes, null);
});

test('two dinners on one day make one reminder with the longest duration', () => {
  const list = mealReminderSchedule([dinner('Soupe', '20 min'), dinner('Gratin', '60 min')], prefs('recipe'), now);
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].names, ['Soupe', 'Gratin']);
  assert.equal(list[0].minutes, 60);
  assert.deepEqual(list[0].fireAt, at(18, 30));
});

test('other entry types, past reminders and nameless entries are handled', () => {
  const list = mealReminderSchedule([
    entry({ entryType: 'snack', recipe: recipe('Pomme') }),
    entry({ entryType: 'side', recipe: recipe('Riz') }),
    entry({ entryType: 'dessert', recipe: recipe('Flan') }),
    entry({ date: '2026-12-01', entryType: 'breakfast', recipe: recipe('Tartine') }),
    entry({ date: '2026-12-03', entryType: 'lunch', title: 'Restes' }),
    entry({ date: '2026-12-04', entryType: 'lunch' }),
  ], prefs('early'), now);
  assert.deepEqual(list.map(r => r.id), ['mealie.reminder.meal.2026-12-03.lunch', 'mealie.reminder.meal.2026-12-04.lunch']);
  assert.deepEqual(list[0].names, ['Restes']);
  assert.deepEqual(list[1].names, []);
});

test('reminderRange covers today to today plus six days', () => {
  assert.deepEqual(reminderRange(now), { start: '2026-12-01', end: '2026-12-07' });
  assert.deepEqual(reminderRange(new Date(2026, 11, 28, 23, 30)), { start: '2026-12-28', end: '2027-01-03' });
});

test('mealReminderText picks the body from the effective lead', () => {
  const t = (key: string, values?: Record<string, string | number>) => `${key}|${JSON.stringify(values ?? {})}`;
  const base = { id: 'x', fireAt: at(19, 15), entryType: 'dinner' as const, mealTime: '19:30', names: ['A', 'B'], minutes: null };
  const title = mealReminderText({ ...base, lead: 'early' }, t).title;
  assert.equal(title, 'appNotifications.mealAt|{"meal":"mealPlan.mealTypes.dinner|{}","time":"19:30"}');
  assert.equal(mealReminderText({ ...base, lead: 'early' }, t).body, 'appNotifications.mealBodySoon|{"names":"A, B"}');
  assert.equal(mealReminderText({ ...base, lead: 'onTime' }, t).body, 'appNotifications.mealBodyNow|{"names":"A, B"}');
  assert.equal(mealReminderText({ ...base, lead: 'recipe', minutes: 45 }, t).body,
    'appNotifications.mealBodyRecipe|{"names":"A, B","minutes":45}');
  assert.match(mealReminderText({ ...base, names: [], lead: 'early' }, t).body, /"names":"mealPlan\.mealTypes\.dinner\|\{\}"/);
});

test('a zero-minute recipe duration counts as unknown', () => {
  const [reminder] = mealReminderSchedule([dinner('Rien', 'PT0M')], prefs('recipe'), now);
  assert.equal(reminder.lead, 'early');
  assert.equal(reminder.minutes, null);
  assert.deepEqual(reminder.fireAt, at(19, 15));
});

test('an entry whose date cannot be parsed produces no reminder', () => {
  assert.deepEqual(mealReminderSchedule([entry({ date: 'not-a-date', title: 'X' })], prefs('early'), now), []);
});
