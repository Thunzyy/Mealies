import * as Haptics from 'expo-haptics';

/** The success buzz once Mealie has confirmed an addition (shopping article, new recipe, planned meal). */
export function successHaptic() {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
}
