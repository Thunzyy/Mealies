import AsyncStorage from '@react-native-async-storage/async-storage';
import { readWithRestore } from './reinstallBackup';
import { reinstallBackup } from './reinstallBackupStore';
import i18n from '../i18n';
import { api } from './mealieApi';
import type { HomeWidgetCopy } from './homeWidgets';
import { createWidgetHost } from './homeWidgetsHost';
import { createHomeWidgetSync } from './homeWidgetSync';
import { nutritionGoalsKey, readNutritionGoals } from './nutritionGoals';
import { planPortionsKey, readPlanPortions } from './planPortions';
import { mealHoursFor, weekdayOfDate } from './notifications/mealHours';
import { loadPreferences } from './notifications/service';

function homeWidgetCopy(): HomeWidgetCopy {
  const t = i18n.t.bind(i18n);
  let format: Intl.NumberFormat | null = null;
  try { format = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 0 }); } catch { /* plain digits */ }
  return {
    today: t('homeWidgets.today'),
    tomorrow: t('homeWidgets.tomorrow'),
    nextHeading: t('homeWidgets.nextHeading'),
    caloriesHeading: t('homeWidgets.caloriesHeading'),
    nothingPlanned: t('homeWidgets.nothingPlanned'),
    refresh: t('homeWidgets.refresh'),
    signedOut: t('homeWidgets.signedOut'),
    noGoal: t('homeWidgets.noGoal'),
    mealType: type => t(`mealPlan.mealTypes.${type}`),
    // Meal hours are shown as set in Settings, like everywhere else in the app.
    time: hhmm => hhmm,
    number: value => (format ? format.format(Math.round(value)) : String(Math.round(value))),
    kcal: amount => t('homeWidgets.kcal', { amount }),
    left: amount => t('homeWidgets.left', { amount }),
    atMostLeft: amount => t('homeWidgets.atMostLeft', { amount }),
    over: amount => t('homeWidgets.over', { amount }),
    planned: (planned, goal) => t('homeWidgets.planned', { planned, goal }),
    missing: count => t('homeWidgets.missing', { count }),
    more: count => t('homeWidgets.more', { count }),
    tomorrowAt: time => t('homeWidgets.tomorrowAt', { time }),
  };
}

let account: { serverUrl: string; userId: string } | null = null;

/** The account whose goals the widgets compare with; null while signed out. */
export function setHomeWidgetAccount(next: { serverUrl: string; userId: string } | null) {
  account = next;
}

const host = createWidgetHost(homeWidgetCopy);

/** Whether this build can show home-screen widgets at all (not Expo Go, not web). */
export const homeWidgetsAvailable = host.available;

/** The one widget sync of the app, driven by HomeWidgetSync. */
export const homeWidgets = createHomeWidgetSync({
  now: () => new Date(),
  readPlan: async (start, end) => (await api.getMealPlans(start, end)).items,
  readHours: async () => {
    const prefs = await loadPreferences();
    return date => mealHoursFor(prefs, weekdayOfDate(date));
  },
  readKcalGoal: async () => {
    const key = account ? nutritionGoalsKey(account.serverUrl, account.userId) : null;
    if (!key) return null;
    return readNutritionGoals(await readWithRestore(AsyncStorage, reinstallBackup, key)).targets.calories ?? null;
  },
  readPortions: async () => {
    const key = account ? planPortionsKey(account.serverUrl, account.userId) : null;
    return key ? readPlanPortions(await AsyncStorage.getItem(key)) : {};
  },
  fetchRecipe: slug => api.getRecipe(slug),
  publish: timeline => host.publish(timeline),
  copy: homeWidgetCopy,
});
