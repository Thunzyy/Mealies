import { useEffect, useState } from 'react';
import { ActivityIndicator, Easing, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { DarkTheme, DefaultTheme, NavigationContainer, type NavigatorScreenParams } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import HomeWidgetSync from '../components/HomeWidgetSync';
import MealReminderSync from '../components/MealReminderSync';
import MobileTabBar from '../components/MobileTabBar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TAB_BAR_HEIGHT, tabBarBottom } from './tabBarLayout';
import { PortalHost } from 'heroui-native/portal';
import { TabBarMinimizeProvider } from './tabBarMinimize';
import TabPreloader from './TabPreloader';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useAuth } from '../context/AuthContext';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { readStartupTab, startupKey, type StartupTab } from '../lib/profileSettings';
import { shoppingPreferenceKey } from '../lib/shoppingPreference';
import { type ThemeColors, useThemedStyles, useTheme } from '../theme';
import { usePushNavigation } from './usePushNavigation';
import { useReminderNavigation } from './useReminderNavigation';

import ConnectScreen from '../screens/auth/ConnectScreen';
import RecipesScreen from '../screens/RecipesScreen';
import RecipeDetailScreen from '../screens/RecipeDetailScreen';
import AddRecipeScreen from '../screens/AddRecipeScreen';
import RecipeEditScreen from '../screens/RecipeEditScreen';
import MealPlanScreen from '../screens/MealPlanScreen';
import ShoppingListsScreen from '../screens/ShoppingListsScreen';
import ShoppingListDetailScreen from '../screens/ShoppingListDetailScreen';
import CookbooksScreen from '../screens/CookbooksScreen';
import CookbookDetailScreen from '../screens/CookbookDetailScreen';
import SettingsScreen from '../screens/SettingsScreen';
import { CookScreen } from '../components/CookPage';
import { SheetScreen } from '../components/AppSheet';
import { navigationRef, type SheetRouteParams } from './navigationRef';
import { sheetOptions } from './sheetOptions';

export type AuthStackParams = {
  Connect: undefined;
};

export type RootStackParams = {
  MainTabs: NavigatorScreenParams<MainTabParams> | undefined;
  Cook: SheetRouteParams;
  Sheet: SheetRouteParams;
};

export type RecipesStackParams = {
  RecipesList: undefined;
  RecipeDetail: { slug: string; name: string; cook?: boolean; returnTo?: 'MealPlan' | 'Cookbooks' };
  AddRecipe: undefined;
  RecipeEdit: { slug: string; name: string; autoParse?: boolean; generatePhoto?: boolean; initialSave?: boolean };
};

export type ShoppingStackParams = {
  ShoppingLists: { chooseList?: boolean } | undefined;
  /** `instant`: the default list, opened without a transition. */
  ShoppingListDetail: { listId: string; listName: string; instant?: boolean };
};

export type CookbooksStackParams = {
  CookbooksList: undefined;
  CookbookDetail: { slug: string; name: string; description?: string; isPublic?: boolean };
};

export type MainTabParams = {
  Recipes: NavigatorScreenParams<RecipesStackParams> | undefined;
  /** `add` opens the add sheet on that day and meal (from Today on Recipes); `at` makes each request new. */
  MealPlan: undefined;
  Shopping: NavigatorScreenParams<ShoppingStackParams> | undefined;
  Cookbooks: NavigatorScreenParams<CookbooksStackParams> | undefined;
  Settings: undefined;
};

const AuthStack = createNativeStackNavigator<AuthStackParams>();
const RootStack = createNativeStackNavigator<RootStackParams>();
const RecipesStack = createNativeStackNavigator<RecipesStackParams>();
const ShoppingStack = createNativeStackNavigator<ShoppingStackParams>();
const CookbooksStack = createNativeStackNavigator<CookbooksStackParams>();
const Tab = createBottomTabNavigator<MainTabParams>();

/** Native horizontal push on Android and the interactive system push on iOS. */
function useStackOptions() {
  const reducedMotion = useReducedMotion();
  const { colors } = useTheme();
  return {
    headerShown: false,
    animation: reducedMotion ? 'none' : 'ios_from_right',
    // Android can detach the previous screen before the closing frame.
    // Keep it behind the opaque page for the duration of a horizontal push.
    presentation: Platform.OS === 'android' && !reducedMotion ? 'transparentModal' : 'card',
    contentStyle: { backgroundColor: colors.background },
  } as const;
}

function RecipesNavigator() {
  const screenOptions = useStackOptions();
  const { colors } = useTheme();
  return (
    <RecipesStack.Navigator screenOptions={screenOptions}>
      <RecipesStack.Screen name="RecipesList" component={RecipesScreen} />
      <RecipesStack.Screen name="RecipeDetail" component={RecipeDetailScreen} />
      {/* A native sheet as tall as its choices, as in Norish. */}
      <RecipesStack.Screen name="AddRecipe" component={AddRecipeScreen} options={sheetOptions(colors)} />
      <RecipesStack.Screen name="RecipeEdit" component={RecipeEditScreen} />
    </RecipesStack.Navigator>
  );
}

function ShoppingNavigator() {
  const { serverUrl, user } = useAuth();
  const screenOptions = useStackOptions();
  return (
    <ShoppingStack.Navigator key={shoppingPreferenceKey(serverUrl, user?.id ?? '')} screenOptions={screenOptions}>
      <ShoppingStack.Screen name="ShoppingLists" component={ShoppingListsScreen} />
      <ShoppingStack.Screen name="ShoppingListDetail" component={ShoppingListDetailScreen}
        options={({ route }) => ({ animation: route.params.instant ? 'none' : screenOptions.animation })} />
    </ShoppingStack.Navigator>
  );
}

function CookbooksNavigator() {
  const screenOptions = useStackOptions();
  return (
    <CookbooksStack.Navigator screenOptions={screenOptions}>
      <CookbooksStack.Screen name="CookbooksList" component={CookbooksScreen} />
      <CookbooksStack.Screen name="CookbookDetail" component={CookbookDetailScreen} />
    </CookbooksStack.Navigator>
  );
}

function MainTabs() {
  const reducedMotion = useReducedMotion();
  const { width } = useWindowDimensions();
  const { user, serverUrl } = useAuth();
  const insets = useSafeAreaInsets();
  const key = startupKey(serverUrl, user?.id ?? '');
  const [initial, setInitial] = useState<{ key: string; tab: StartupTab }>();
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(key).then(readStartupTab).catch((): StartupTab => 'Recipes').then(tab => {
      if (active) setInitial({ key, tab });
    });
    return () => { active = false; };
  }, [key]);
  usePushNavigation(initial?.key === key);
  useReminderNavigation(initial?.key === key);
  if (initial?.key !== key) return null;
  return (
    <TabBarMinimizeProvider>
    <Tab.Navigator initialRouteName={initial.tab} tabBar={props => <><TabPreloader state={props.state} navigation={props.navigation} /><MobileTabBar {...props} /></>} screenOptions={{
      headerShown: false, tabBarHideOnKeyboard: true,
      // React Navigation drives the outgoing and incoming scenes together.
      // Keep the tab bar fixed and use tab order to reverse the trip back.
      ...(reducedMotion ? { animation: 'none' as const } : {
        animation: 'shift' as const,
        transitionSpec: { animation: 'timing' as const, config: { duration: 240, easing: Easing.bezier(0.32, 0.72, 0, 1) } },
        sceneStyleInterpolator: ({ current }) => ({
          sceneStyle: { transform: [{ translateX: current.progress.interpolate({
            inputRange: [-1, 0, 1], outputRange: [-width, 0, width],
          }) }] },
        }),
      }),
      tabBarStyle: { position: 'absolute', height: TAB_BAR_HEIGHT + tabBarBottom(insets.bottom, Platform.OS) },
    }}>
      <Tab.Screen name="Recipes" component={RecipesNavigator} />
      <Tab.Screen name="MealPlan" component={MealPlanScreen} />
      <Tab.Screen name="Shopping" component={ShoppingNavigator} listeners={({ navigation }) => ({
        tabPress: event => {
          // Keep the default detail open instead of the stack's active-tab pop-to-top.
          if (navigation.isFocused()) event.preventDefault();
        },
      })} />
      <Tab.Screen name="Cookbooks" component={CookbooksNavigator} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
    <PortalHost name="tab-pages" />
    </TabBarMinimizeProvider>
  );
}

function AuthNavigator() {
  const screenOptions = useStackOptions();
  return (
    <AuthStack.Navigator screenOptions={screenOptions}>
      <AuthStack.Screen name="Connect" component={ConnectScreen} />
    </AuthStack.Navigator>
  );
}

function AuthedNavigator() {
  const screenOptions = useStackOptions();
  const { colors } = useTheme();
  return (
    <>
      <MealReminderSync />
      <HomeWidgetSync />
      <RootStack.Navigator screenOptions={screenOptions} initialRouteName="MainTabs">
        <RootStack.Screen name="MainTabs" component={MainTabs} />
        <RootStack.Screen name="Cook" component={CookScreen} />
        {/* Every AppSheet shows here, above the tabs. */}
        <RootStack.Screen name="Sheet" component={SheetScreen} options={({ route }) => sheetOptions(colors, route.params.expand)} getId={({ params }) => params.id} />
      </RootStack.Navigator>
    </>
  );
}

export default function RootNavigator() {
  const { colors, theme } = useTheme();
  const styles = useThemedStyles(createStyles);
  const navigationTheme = {
    ...(theme === 'dark' ? DarkTheme : DefaultTheme),
    colors: {
      ...(theme === 'dark' ? DarkTheme.colors : DefaultTheme.colors),
      primary: colors.primary,
      background: colors.background,
      card: colors.surface,
      text: colors.textPrimary,
      border: colors.border,
      notification: colors.error,
    },
  };
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  return (
    <NavigationContainer ref={navigationRef} theme={navigationTheme}>
      {user
        ? <AuthedNavigator />
        : <AuthNavigator />
      }
    </NavigationContainer>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  loading: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
