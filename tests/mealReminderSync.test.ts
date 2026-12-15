import test, { beforeEach } from 'node:test';
import Module from 'node:module';
import assert from 'node:assert/strict';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '../src/lib/notifications/preferences';
import type * as Service from '../src/lib/notifications/service';

function stub(request: string, exports: NodeModule['exports']) {
  const path = require.resolve(request);
  const mod = new Module(path);
  mod.filename = path;
  mod.loaded = true;
  mod.exports = exports;
  require.cache[path] = mod;
}

interface Scheduled { identifier: string }
interface FakeState {
  scheduled: Scheduled[]; scheduleCalls: number; stored: string | null; permission: string;
  fetch: () => Promise<{ items: unknown[] }>;
}
const fake: FakeState = {
  scheduled: [],
  scheduleCalls: 0,
  stored: null,
  permission: 'granted',
  fetch: async () => ({ items: [] }),
};
const day = new Date(Date.now() + 86_400_000);
const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
const dinner = { id: 1, date: iso, entryType: 'dinner', title: 'Soupe' };

stub('../src/i18n', { __esModule: true, default: { t: () => '' } });
stub('react-native', { Platform: { OS: 'ios' }, Linking: { openSettings: async () => undefined } });
stub('@react-native-async-storage/async-storage', { __esModule: true, default: {
  getItem: async () => fake.stored, setItem: async (_k: string, v: string) => { fake.stored = v; },
} });
stub('expo-notifications', {
  SchedulableTriggerInputTypes: { DATE: 'date', WEEKLY: 'weekly' },
  PermissionStatus: { GRANTED: 'granted', DENIED: 'denied' },
  AndroidImportance: { DEFAULT: 3 },
  getPermissionsAsync: async () => ({ status: fake.permission }),
  getAllScheduledNotificationsAsync: async () => [...fake.scheduled],
  cancelScheduledNotificationAsync: async (id: string) => { fake.scheduled = fake.scheduled.filter(s => s.identifier !== id); },
  scheduleNotificationAsync: async ({ identifier }: Scheduled) => { fake.scheduleCalls += 1; fake.scheduled.push({ identifier }); },
});
stub('../src/lib/mealieApi', { api: { getMealPlans: () => fake.fetch() } });
// SAFETY: the module is loaded after its boundaries are stubbed and has the declared shape.
const service: typeof Service = require('../src/lib/notifications/service');

const t = (key: string) => key;
const ids = () => fake.scheduled.map(s => s.identifier).sort();
const enable = () => { fake.stored = JSON.stringify({ ...DEFAULT_NOTIFICATION_PREFERENCES, mealReminder: true, planningReminder: false }); };
const PREFIX = 'mealie.reminder.meal.';

beforeEach(() => {
  fake.scheduled = [];
  fake.scheduleCalls = 0;
  fake.permission = 'granted';
  fake.fetch = async () => ({ items: [] });
  enable();
});

test('first grant schedules the weekly reminder once even offline', async () => {
  fake.stored = null;
  fake.fetch = async () => { throw new Error('offline'); };
  fake.permission = 'denied';
  await service.syncMealReminders(t);
  assert.deepEqual(ids(), []);
  fake.permission = 'granted';
  await service.syncMealReminders(t);
  await service.syncMealReminders(t);
  assert.deepEqual(ids(), ['mealie.reminder.planning']);
  assert.equal(fake.scheduleCalls, 1);
});

test('a failed fetch leaves existing reminders untouched', async () => {
  fake.scheduled = [{ identifier: `${PREFIX}old` }];
  fake.fetch = async () => { throw new Error('offline'); };
  await service.syncMealReminders(t);
  assert.deepEqual(ids(), [`${PREFIX}old`]);
});

test('reminders off or permission denied cancels meal reminders', async () => {
  fake.scheduled = [{ identifier: `${PREFIX}old` }];
  fake.permission = 'denied';
  await service.syncMealReminders(t);
  assert.deepEqual(ids(), []);
  fake.scheduled = [{ identifier: `${PREFIX}old` }];
  fake.permission = 'granted';
  fake.stored = JSON.stringify({ ...DEFAULT_NOTIFICATION_PREFERENCES, mealReminder: false, planningReminder: false });
  await service.syncMealReminders(t);
  assert.deepEqual(ids(), []);
});

test('cancel only removes ids under the meal prefix', async () => {
  fake.scheduled = [{ identifier: `${PREFIX}a` }, { identifier: 'mealie.reminder.meal' }, { identifier: 'mealie.reminder.planning' }];
  await service.cancelMealReminders();
  assert.deepEqual(ids(), ['mealie.reminder.meal', 'mealie.reminder.planning']);
});

test('a sync requested during a running one runs exactly once more', async () => {
  let fetches = 0;
  let release: () => void = () => undefined;
  const gate = new Promise<void>(resolve => { release = resolve; });
  fake.fetch = async () => { fetches += 1; if (fetches === 1) await gate; return { items: [] }; };
  const first = service.syncMealReminders(t);
  await new Promise(resolve => setTimeout(resolve, 10));
  const second = service.syncMealReminders(t);
  const third = service.syncMealReminders(t);
  release();
  await Promise.all([first, second, third]);
  assert.equal(fetches, 2);
});

test('schedules reminders for planned meals', async () => {
  fake.fetch = async () => ({ items: [dinner] });
  await service.syncMealReminders(t);
  assert.deepEqual(ids(), [`${PREFIX}${iso}.dinner`]);
});

test('a sync still in flight at sign-out schedules nothing', async () => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>(resolve => { release = resolve; });
  fake.fetch = async () => { await gate; return { items: [dinner] }; };
  const sync = service.syncMealReminders(t);
  await new Promise(resolve => setTimeout(resolve, 10));
  const stopped = service.stopMealReminderSync();
  release();
  await Promise.all([sync, stopped]);
  assert.equal(fake.scheduleCalls, 0);
  assert.deepEqual(ids(), []);
});

test('a legacy daily reminder is removed by a sync, even when reminders are off', async () => {
  fake.scheduled = [{ identifier: 'mealie.reminder.meal' }, { identifier: 'mealie.reminder.planning' }];
  fake.stored = JSON.stringify({ ...DEFAULT_NOTIFICATION_PREFERENCES, mealReminder: false });
  await service.syncMealReminders(t);
  assert.deepEqual(ids(), ['mealie.reminder.planning']);
});

test('a sync started after sign-out began keeps its reminders', async () => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let fetches = 0;
  fake.fetch = async () => { fetches += 1; if (fetches === 1) await gate; return { items: [dinner] }; };
  const old = service.syncMealReminders(t);
  await new Promise(resolve => setTimeout(resolve, 10));
  const stopped = service.stopMealReminderSync();
  const fresh = service.syncMealReminders(t); // new session signs in while the old run is still in flight
  release();
  await Promise.all([old, stopped, fresh]);
  assert.deepEqual(ids(), [`${PREFIX}${iso}.dinner`]);
});

test('changing one meal hour from the planning keeps every other saved preference and notifies listeners', async () => {
  fake.stored = JSON.stringify({ ...DEFAULT_NOTIFICATION_PREFERENCES, mealReminder: true, mealLead: 'recipe', planningReminder: true });
  let notified = 0;
  const stop = service.subscribeMealReminderSettings(() => { notified += 1; });
  const saved = await service.saveMealHour('dinner', '20:15', { channel: 'c', planningTitle: 'p', planningBody: 'b' });
  stop();
  const stored = JSON.parse(fake.stored ?? '{}');
  assert.equal(stored.mealHours.dinner, '20:15');
  assert.equal(stored.mealHours.lunch, DEFAULT_NOTIFICATION_PREFERENCES.mealHours.lunch);
  assert.equal(stored.mealLead, 'recipe');
  assert.equal(stored.planningReminder, true);
  assert.equal(saved.mealHours.dinner, '20:15');
  assert.equal(notified, 1);
});

test('an off-grid meal hour is refused without touching saved preferences', async () => {
  const before = fake.stored;
  await assert.rejects(service.saveMealHour('lunch', '12:10', { channel: 'c', planningTitle: 'p', planningBody: 'b' }));
  assert.equal(fake.stored, before);
});
