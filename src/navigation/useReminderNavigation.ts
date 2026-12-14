import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParams } from './RootNavigator';

function opensPlanning(response: Notifications.NotificationResponse | null | undefined): response is Notifications.NotificationResponse {
  if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return false;
  return response.notification.request.content.data?.target === 'MealPlan';
}

/** A tap on a local reminder (meal or weekly planning) opens the planning tab. */
export function useReminderNavigation(ready: boolean) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams, 'MainTabs'>>();
  useEffect(() => {
    if (!ready || Platform.OS === 'web') return;
    const open = (response: Notifications.NotificationResponse | null | undefined) => {
      if (!opensPlanning(response)) return;
      navigation.navigate('MainTabs', { screen: 'MealPlan' });
      const latest = Notifications.getLastNotificationResponse()?.notification.request.identifier;
      if (latest === response.notification.request.identifier) Notifications.clearLastNotificationResponse();
    };
    const tap = Notifications.addNotificationResponseReceivedListener(open);
    const openLast = () => open(Notifications.getLastNotificationResponse());
    openLast();
    const resume = AppState.addEventListener('change', state => { if (state === 'active') openLast(); });
    return () => { tap.remove(); resume.remove(); };
  }, [ready, navigation]);
}
