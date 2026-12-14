import { useContext, useEffect, useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Keyboard, Platform, StyleSheet, View } from 'react-native';
import type { AppIconName } from './AppIcon';
import { getFocusedRouteNameFromRoute } from '@react-navigation/native';
import { BottomTabBarHeightCallbackContext, type BottomTabBarProps } from '@react-navigation/bottom-tabs';
import GlassTabBar, { tabChangeHaptic } from './GlassTabBar';
import { TAB_BAR_HEIGHT, tabBarBottom } from '../navigation/tabBarLayout';
import { useThemedStyles } from '../theme';

const destinations = [
  { name: 'Recipes', label: 'navigation.recipes', icon: 'utensils' },
  { name: 'MealPlan', label: 'navigation.mealPlan', icon: 'calendar' },
  { name: 'Shopping', label: 'navigation.shopping', icon: 'basket' },
  { name: 'Cookbooks', label: 'navigation.cookbooks', icon: 'book' },
  { name: 'Settings', label: 'navigation.settings', icon: 'settings' },
] satisfies { name: string; label: string; icon: AppIconName }[];

/**
 * Screens without the tabs. Full-screen forms with their own back and Save: tabs there would sit over
 * the fields and reappear each time the keyboard closes, and leaving through a tab would drop the edit.
 * What can I make has its own Find recipes action at the bottom, which the bar would cover.
 */
export const SCREENS_WITHOUT_TABS = new Set(['RecipeEdit', 'AddRecipe']);

export default function MobileTabBar({ state, navigation, insets }: BottomTabBarProps) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const activeRoute = state.routes[state.index];
  const focusedScreen = getFocusedRouteNameFromRoute(activeRoute) ?? '';
  const screenKey = `${activeRoute.key}:${focusedScreen}`;
  const [keyboardScreen, setKeyboardScreen] = useState<string | null>(null);
  const onHeightChange = useContext(BottomTabBarHeightCallbackContext);
  const bottom = tabBarBottom(insets.bottom, Platform.OS);
  const hidden = keyboardScreen === screenKey || SCREENS_WITHOUT_TABS.has(focusedScreen);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setKeyboardScreen(screenKey));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboardScreen(null));
    setKeyboardScreen(null);
    return () => { shown.remove(); hidden.remove(); };
  }, [screenKey]);
  useLayoutEffect(() => { onHeightChange?.(hidden ? 0 : TAB_BAR_HEIGHT + bottom); }, [bottom, hidden, onHeightChange]);
  if (hidden) return null;
  const routes = state.routes.flatMap(route => {
    const destination = destinations.find(item => item.name === route.name);
    return destination ? [{ route, destination }] : [];
  });
  const select = (index: number) => {
    const { route } = routes[index] ?? {};
    if (!route) return;
    const selected = state.routes[state.index]?.key === route.key;
    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (selected || event.defaultPrevented) return;
    navigation.navigate(route.name, route.params);
    tabChangeHaptic();
  };
  return <View pointerEvents="box-none" style={[styles.shelf, { bottom, left: insets.left + 12, right: insets.right + 12 }]}>
    <GlassTabBar onSelect={select} screenKey={screenKey}
      selectedIndex={Math.max(0, routes.findIndex(({ route }) => route.key === activeRoute.key))}
      tabs={routes.map(({ route, destination }) => ({ key: route.key, label: t(destination.label), icon: destination.icon }))} />
  </View>;
}

const createStyles = () => StyleSheet.create({
  shelf: { position: 'absolute', zIndex: 1 },
});
