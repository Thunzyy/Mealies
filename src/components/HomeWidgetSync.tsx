import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { subscribeNutritionGoals } from '../hooks/useNutritionGoals';
import { subscribePlanPortions } from '../hooks/usePlanPortions';
import { homeWidgets, homeWidgetsAvailable, setHomeWidgetAccount } from '../lib/homeWidgetsRuntime';
import { subscribeMealPlanChanges } from '../lib/mealPlanChanges';
import { subscribeMealReminderSettings } from '../lib/notifications/service';

/** Keeps the home-screen widgets in step with the plan, meal hours and goals while signed in. */
export default function HomeWidgetSync() {
  // `t` changes with the interface language, so the widgets' text follows it.
  const { t } = useTranslation();
  const { serverUrl, user } = useAuth();
  const userId = user?.id ?? '';

  useEffect(() => {
    // Without widgets (Expo Go, web), reading the plan and recipes would be wasted requests.
    if (!homeWidgetsAvailable) return undefined;
    setHomeWidgetAccount(userId ? { serverUrl, userId } : null);
    const sync = () => { homeWidgets.sync().catch(() => undefined); };
    sync();
    const appState = AppState.addEventListener('change', state => { if (state === 'active') sync(); });
    const unsubscribers = [subscribeMealPlanChanges(sync), subscribeMealReminderSettings(sync), subscribeNutritionGoals(sync), subscribePlanPortions(sync)];
    return () => {
      appState.remove();
      for (const unsubscribe of unsubscribers) unsubscribe();
    };
  }, [t, serverUrl, userId]);

  // Sign-out unmounts the signed-in stack: the widgets stop showing that account's plan.
  useEffect(() => () => {
    if (!homeWidgetsAvailable) return;
    setHomeWidgetAccount(null);
    homeWidgets.stop().catch(() => undefined);
  }, []);

  return null;
}
