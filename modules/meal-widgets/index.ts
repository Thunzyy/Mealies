import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

interface NativeMealWidgets {
  /** Stores the prepared timeline (JSON `[{ t, p }]`) and redraws every placed widget. */
  update(timeline: string): Promise<void>;
}

// Absent in Expo Go and on iOS: every call then resolves without doing anything.
const native = Platform.OS === 'android' ? requireOptionalNativeModule<NativeMealWidgets>('MealWidgets') : null;

export const mealWidgetsNative = {
  available: native !== null,
  async update(timeline: string): Promise<void> {
    try { await native?.update(timeline); } catch { /* widgets keep their previous content */ }
  },
};
