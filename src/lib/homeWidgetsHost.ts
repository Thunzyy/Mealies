import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type { Widget } from 'expo-widgets';
import { mealWidgetsNative } from '../../modules/meal-widgets';
import { placeholderWidgetProps, withoutNulls, type HomeWidgetCopy, type HomeWidgetEntry, type HomeWidgetProps } from './homeWidgets';

export interface WidgetHost {
  /** False in Expo Go, on web and without the native module: nothing to keep in step. */
  available: boolean;
  publish(timeline: readonly HomeWidgetEntry[]): Promise<void>;
}

const noopHost: WidgetHost = { available: false, async publish() {} };

/** Names shared with the expo-widgets entries of app.json. */
export const IOS_WIDGET_NAMES = ['MealieNextMeal', 'MealieToday', 'MealieCalories'] as const;

/** WidgetKit through expo-widgets: one timeline, the same for the three widgets. */
function iosHost(copy: () => HomeWidgetCopy): WidgetHost {
  const available = requireOptionalNativeModule('ExpoWidgets') !== null;
  let widgets: Promise<Widget<HomeWidgetProps>[] | null> | null = null;
  // expo-widgets throws on import when its native module is absent (Expo Go): check, then load lazily.
  const load = () => widgets ??= available
    ? Promise.all([import('expo-widgets'), import('../widgets/NextMealWidget'), import('../widgets/TodayWidget'), import('../widgets/CaloriesWidget')])
      .then(([module, next, today, calories]) => {
        // The placeholder WidgetKit renders before the first timeline needs props too.
        const initial = withoutNulls(placeholderWidgetProps(copy()));
        return [
          module.createWidget<HomeWidgetProps>(IOS_WIDGET_NAMES[0], next.NextMealWidgetLayout, initial),
          module.createWidget<HomeWidgetProps>(IOS_WIDGET_NAMES[1], today.TodayWidgetLayout, initial),
          module.createWidget<HomeWidgetProps>(IOS_WIDGET_NAMES[2], calories.CaloriesWidgetLayout, initial),
        ];
      })
      .catch(() => null)
    : Promise.resolve(null);
  return {
    available,
    async publish(timeline) {
      try {
        const created = await load();
        // No null may reach App Group UserDefaults (see withoutNulls).
        const entries = timeline.map(entry => ({ date: entry.date, props: withoutNulls(entry.props) }));
        for (const widget of created ?? []) widget.updateTimeline(entries);
      } catch { /* WidgetKit unavailable: the widgets keep their previous timeline */ }
    },
  };
}

/** The native AppWidgetProviders of modules/meal-widgets read the same timeline. */
function androidHost(): WidgetHost {
  if (!mealWidgetsNative.available) return noopHost;
  return {
    available: true,
    async publish(timeline) {
      await mealWidgetsNative.update(JSON.stringify(timeline.map(entry => ({ t: entry.date.getTime(), p: entry.props }))));
    },
  };
}

export function createWidgetHost(copy: () => HomeWidgetCopy): WidgetHost {
  if (Platform.OS === 'ios') return iosHost(copy);
  if (Platform.OS === 'android') return androidHost();
  return noopHost;
}
