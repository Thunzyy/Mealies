import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import type { PhotoSession } from './mealPhotos';
import { api } from '../mealieApi';
import { resetDayMealHours, withMealHour } from './mealHours';
import { mealReminderSchedule, mealReminderText, reminderRange, type MealReminder, type ReminderText } from './mealReminders';
import {
  MEAL_REMINDER_ID, MEAL_REMINDER_PREFIX, PLANNING_REMINDER_ID, REMINDER_CHANNEL,
  readNotificationPreferences, reminderPlan, type MealReminderType, type NotificationPreferences, type Weekday,
} from './preferences';

export type PermissionState = 'granted' | 'denied' | 'undetermined';

const preferencesStorage = 'mealie.notifications.v1';
let handlerInstalled = false;
/** Show reminders as banners while the app is open too. */
export function installNotificationHandler(force = false) {
  if (handlerInstalled && !force) return;
  handlerInstalled = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

async function ensureChannel(name: string) {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL, {
    name, importance: Notifications.AndroidImportance.DEFAULT,
  });
}

function toState(status: Notifications.PermissionStatus): PermissionState {
  if (status === Notifications.PermissionStatus.GRANTED) return 'granted';
  return status === Notifications.PermissionStatus.DENIED ? 'denied' : 'undetermined';
}

export async function getPermission(): Promise<PermissionState> {
  const result = await Notifications.getPermissionsAsync();
  return toState(result.status);
}

/** Android 13+ needs a channel before the runtime prompt appears. */
export async function requestPermission(channelName: string): Promise<PermissionState> {
  await ensureChannel(channelName);
  const result = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowSound: true, allowBadge: false },
  });
  return toState(result.status);
}

export async function loadPreferences() {
  return readNotificationPreferences(await AsyncStorage.getItem(preferencesStorage));
}

export interface ReminderCopy { channel: string; planningTitle: string; planningBody: string }

/** Persist first, then replace this app's scheduled reminders. */
export async function savePreferences(prefs: NotificationPreferences, copy: ReminderCopy) {
  await AsyncStorage.setItem(preferencesStorage, JSON.stringify(prefs));
  try {
    await applyReminders(prefs, copy);
  } finally {
    for (const listener of settingsListeners) listener();
  }
}

/**
 * Changes one meal hour from outside Settings (the planning): the usual hour, or only
 * one weekday's with `day`. Reads the stored preferences first so a screen holding an
 * older copy never overwrites other choices.
 */
export async function saveMealHour(type: MealReminderType, time: string, copy: ReminderCopy, day?: Weekday): Promise<NotificationPreferences> {
  const next = withMealHour(await loadPreferences(), type, time, day);
  await savePreferences(next, copy);
  return next;
}

/** Gives one weekday the usual meal hours back. */
export async function resetMealHoursDay(day: Weekday, copy: ReminderCopy): Promise<NotificationPreferences> {
  const next = resetDayMealHours(await loadPreferences(), day);
  await savePreferences(next, copy);
  return next;
}

const settingsListeners = new Set<() => void>();

/** Lets the signed-in app re-sync meal reminders after Settings changed them. */
export function subscribeMealReminderSettings(listener: () => void): () => void {
  settingsListeners.add(listener);
  return () => { settingsListeners.delete(listener); };
}

async function applyReminders(prefs: NotificationPreferences, copy: ReminderCopy) {
  await Promise.all([MEAL_REMINDER_ID, PLANNING_REMINDER_ID].map(id =>
    Notifications.cancelScheduledNotificationAsync(id).catch(() => undefined)));
  const plan = reminderPlan(prefs);
  if (plan.length === 0) return;
  await ensureChannel(copy.channel);
  for (const item of plan) {
    const content = { title: copy.planningTitle, body: copy.planningBody, data: { target: 'MealPlan' } };
    const trigger = { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: item.trigger.weekday, hour: item.trigger.hour, minute: item.trigger.minute, channelId: REMINDER_CHANNEL } as const;
    await Notifications.scheduleNotificationAsync({ identifier: item.id, content, trigger });
  }
}

export async function cancelMealReminders(): Promise<void> {
  if (Platform.OS === 'web') return;
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(scheduled
    .filter(item => item.identifier.startsWith(MEAL_REMINDER_PREFIX))
    .map(item => Notifications.cancelScheduledNotificationAsync(item.identifier).catch(() => undefined)));
}

async function scheduleMealReminders(
  reminders: MealReminder[], text: (reminder: MealReminder) => ReminderText, channel: string,
  photos: Map<string, string>, active: () => boolean,
): Promise<void> {
  if (Platform.OS === 'web') return;
  await cancelMealReminders();
  if (reminders.length === 0) return;
  await ensureChannel(channel);
  for (const reminder of reminders) {
    try {
      if (!active()) return;
      const { title, body } = text(reminder);
      const name = photos.get(reminder.id);
      const attachments = name && Platform.OS === 'ios'
        ? await import('./mealPhotos').then(module => module.attachment(name)).catch(() => undefined) : undefined;
      const data = name && Platform.OS === 'android' ? { target: 'MealPlan', mealPhoto: name } : { target: 'MealPlan' };
      const trigger = { type: Notifications.SchedulableTriggerInputTypes.DATE, date: reminder.fireAt, channelId: REMINDER_CHANNEL } as const;
      const request = { identifier: reminder.id, content: { title, body, data }, trigger };
      if (attachments) {
        try {
          await Notifications.scheduleNotificationAsync({ ...request, content: { ...request.content, attachments } });
          continue;
        } catch { /* Retry without the attachment under the same identifier. */ }
      }
      await Notifications.scheduleNotificationAsync(request);
    } catch {
      // One failed reminder must not drop the others.
    }
  }
}

type Translate = (key: string, values?: Record<string, string | number>) => string;

// Bumped by stopMealReminderSync: a sync that started earlier must not schedule.
let generation = 0;
// Counts sync requests so a sign-out can tell whether a new session asked for one meanwhile.
let requests = 0;

async function runMealReminderSync(t: Translate, session?: PhotoSession): Promise<void> {
  if (Platform.OS === 'web') return;
  // The former repeating daily reminder is superseded by the per-meal ones.
  await Notifications.cancelScheduledNotificationAsync(MEAL_REMINDER_ID).catch(() => undefined);
  const started = generation;
  const prefs = await loadPreferences();
  if (started !== generation) return;
  const granted = await getPermission() === 'granted';
  if (started !== generation) return;
  // First activation has no saved settings yet. Restore the weekly request even if the meal plan is offline.
  if (granted && prefs.planningReminder) {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    if (started !== generation) return;
    if (!scheduled.some(item => item.identifier === PLANNING_REMINDER_ID)) {
      await applyReminders(prefs, {
        channel: t('appNotifications.channel'),
        planningTitle: t('appNotifications.planningTitle'), planningBody: t('appNotifications.planningBody'),
      });
    }
  }
  if (!prefs.mealReminder || !granted) {
    if (started === generation) {
      await cancelMealReminders();
      if (session) await import('./mealPhotos').then(module => module.pruneMealPhotos(new Set())).catch(() => {});
    }
    return;
  }
  const now = new Date();
  const range = reminderRange(now);
  let items;
  try {
    ({ items } = await api.getMealPlans(range.start, range.end));
  } catch {
    return; // Offline or server error: keep the reminders already scheduled.
  }
  if (started !== generation) return;
  const reminders = mealReminderSchedule(items, prefs, now);
  const active = () => started === generation;
  const images = session ? await import('./mealPhotos').then(module => module.mealPhotos(reminders, session, active))
    .catch(() => new Map<string, string>()) : new Map<string, string>();
  if (!active()) return;
  await scheduleMealReminders(reminders, reminder => mealReminderText(reminder, t), t('appNotifications.channel'), images, active);
  if (active() && session) {
    await import('./mealPhotos').then(module => module.pruneMealPhotos(new Set(images.values()))).catch(() => {});
  }
}

let syncing: Promise<void> | null = null;
let syncQueued: { t: Translate; session?: PhotoSession } | null = null;

/** Serialized: a request made during a running sync triggers exactly one more run afterwards. */
export function syncMealReminders(t: Translate, session?: PhotoSession): Promise<void> {
  requests += 1;
  if (syncing) {
    syncQueued = { t, session };
    return syncing;
  }
  const run = (async () => {
    try {
      await runMealReminderSync(t, session);
    } finally {
      const next = syncQueued;
      syncQueued = null;
      syncing = null;
      if (next) await syncMealReminders(next.t, next.session);
    }
  })();
  syncing = run;
  return run;
}

/** Sign-out: invalidate running/queued syncs, wait for them, then drop every meal reminder. */
export async function stopMealReminderSync(): Promise<void> {
  generation += 1;
  syncQueued = null;
  const mark = requests;
  await syncing?.catch(() => undefined);
  // A sync requested since belongs to a new session: its reminders must survive.
  if (requests === mark) {
    await cancelMealReminders();
    if (requests === mark) await import('./mealPhotos').then(module => module.pruneMealPhotos(new Set())).catch(() => {});
  }
}
