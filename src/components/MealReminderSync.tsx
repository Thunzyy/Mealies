import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { usePush } from '../context/PushContext';
import { subscribeMealPlanChanges } from '../lib/mealPlanChanges';
import { stopMealReminderSync, subscribeMealReminderSettings, syncMealReminders } from '../lib/notifications/service';

/** Keeps the scheduled meal reminders in step with the plan while signed in. Renders nothing. */
export default function MealReminderSync() {
  // `t` changes with the interface language, so notification text follows it.
  const { t } = useTranslation();
  const { permission } = usePush();
  const { serverUrl, user, token } = useAuth();
  const userId = user?.id;

  useEffect(() => {
    const photos = userId && token ? { serverUrl, token, userId } : undefined;
    const sync = () => { syncMealReminders(t, photos).catch(() => undefined); };
    sync();
    const appState = AppState.addEventListener('change', state => { if (state === 'active') sync(); });
    const unsubscribePlan = subscribeMealPlanChanges(sync);
    const unsubscribeSettings = subscribeMealReminderSettings(sync);
    return () => {
      appState.remove();
      unsubscribePlan();
      unsubscribeSettings();
    };
  }, [t, permission, serverUrl, token, userId]);

  // Sign-out unmounts the signed-in stack: drop the reminders of that account.
  useEffect(() => () => { stopMealReminderSync().catch(() => undefined); }, []);

  return null;
}
