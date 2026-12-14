import AsyncStorage from '@react-native-async-storage/async-storage';
import i18n from '../i18n';
import { COOK_DISMISS_TARGET, type CookActivityCopy } from './cookActivity';
import { CookActivityCoordinator, type StoragePort } from './cookActivityCoordinator';
import { createActivityHost, listenActivityButtons } from './cookActivityHost';
import { createAlarmPort, type CookAlarmCopy } from './cookAlarm';

function cookActivityCopy(): CookActivityCopy {
  return {
    step: (current, total) => i18n.t('cookActivity.step', { current, total }),
    timerDone: i18n.t('cookActivity.timerDone'),
    paused: i18n.t('cookActivity.paused'),
    alarmTitle: i18n.t('cookActivity.alarmTitle'),
    alarmBody: (recipeName, label) => (label ? i18n.t('cookActivity.alarmBodyLabel', { recipe: recipeName, label }) : i18n.t('cookActivity.alarmBody', { recipe: recipeName })),
    dismiss: i18n.t('cookActivity.dismiss'),
  };
}

export function cookAlarmCopy(): CookAlarmCopy {
  return {
    channel: i18n.t('cookActivity.alarmChannel'),
    deniedTitle: i18n.t('cookActivity.deniedTitle'),
    deniedBody: i18n.t('cookActivity.deniedBody'),
    exactTitle: i18n.t('cookActivity.exactTitle'),
    exactBody: i18n.t('cookActivity.exactBody'),
    openSettings: i18n.t('cookActivity.openSettings'),
    later: i18n.t('cookActivity.later'),
  };
}

const storage: StoragePort = {
  get: key => AsyncStorage.getItem(key),
  set: (key, value) => AsyncStorage.setItem(key, value),
  remove: key => AsyncStorage.removeItem(key),
  keys: async () => [...await AsyncStorage.getAllKeys()],
};

/** The one coordinator of the app: every recipe screen reports to it. */
export const cookActivity = new CookActivityCoordinator({
  host: createActivityHost(() => i18n.t('cookActivity.activityChannel')),
  alarm: createAlarmPort(() => i18n.t('cookActivity.alarmChannel')),
  storage,
  now: Date.now,
  copy: cookActivityCopy,
});

// The Live Activity's button on a finished timer runs an App Intent in this process.
listenActivityButtons(target => { if (target === COOK_DISMISS_TARGET) void cookActivity.dismissFinished().catch(() => undefined); });
