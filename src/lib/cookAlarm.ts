import { Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { cookActivityNative } from '../../modules/cook-activity';
import { AppAlert } from './appAlert';
import type { AlarmPort } from './cookActivityCoordinator';

export const COOK_ALARM_CHANNEL = 'cook-timer';
const DENIED_NOTICE_KEY = 'mealie_go.cook_timer.denied_notice.v1';
const EXACT_NOTICE_KEY = 'mealie_go.cook_timer.exact_notice.v1';

async function ensureChannel(name: string) {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(COOK_ALARM_CHANNEL, {
    name, importance: Notifications.AndroidImportance.HIGH, sound: 'default', vibrationPattern: [0, 400, 200, 400],
  });
}

/** The timer's alarm: one local notification at the deadline, replaced by id and never doubled.
 * It is left scheduled if the OS ends the app, so it still rings for food in the oven. */
export function createAlarmPort(channelName: () => string): AlarmPort {
  return {
    async schedule(id, at, title, body) {
      if (Platform.OS === 'web') return;
      try {
        await ensureChannel(channelName());
        await Notifications.cancelScheduledNotificationAsync(id).catch(() => undefined);
        await Notifications.scheduleNotificationAsync({
          identifier: id,
          content: { title, body, sound: 'default', interruptionLevel: 'active' },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(at), channelId: COOK_ALARM_CHANNEL },
        });
      } catch {
        // Permission refused or scheduling unavailable: the timer keeps working on screen.
      }
    },
    async cancel(id) {
      if (Platform.OS === 'web') return;
      await Notifications.cancelScheduledNotificationAsync(id).catch(() => undefined);
    },
  };
}

export interface CookAlarmCopy {
  channel: string;
  deniedTitle: string;
  deniedBody: string;
  exactTitle: string;
  exactBody: string;
  openSettings: string;
  later: string;
}

async function noticeOnce(key: string): Promise<boolean> {
  try {
    if (await AsyncStorage.getItem(key)) return false;
    await AsyncStorage.setItem(key, '1');
    return true;
  } catch {
    return false;
  }
}

/** Runs when a timer starts. Asks for notifications the first time, then explains once
 * if alerts cannot ring (refused) or may ring late (Android exact alarms off). Never blocks. */
export async function prepareCookAlarm(copy: CookAlarmCopy): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await ensureChannel(copy.channel);
    let { status } = await Notifications.getPermissionsAsync();
    if (status === Notifications.PermissionStatus.UNDETERMINED) {
      ({ status } = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } }));
    }
    if (status !== Notifications.PermissionStatus.GRANTED) {
      if (await noticeOnce(DENIED_NOTICE_KEY)) {
        AppAlert.alert(copy.deniedTitle, copy.deniedBody, [
          { text: copy.later, style: 'cancel' },
          { text: copy.openSettings, onPress: () => { void Linking.openSettings(); } },
        ]);
      }
      return;
    }
    if (Platform.OS === 'android' && !(await cookActivityNative.canScheduleExactAlarms()) && await noticeOnce(EXACT_NOTICE_KEY)) {
      AppAlert.alert(copy.exactTitle, copy.exactBody, [
        { text: copy.later, style: 'cancel' },
        { text: copy.openSettings, onPress: () => { void cookActivityNative.openExactAlarmSettings(); } },
      ]);
    }
  } catch {
    // Notifications unavailable: the on-screen timer still works.
  }
}
