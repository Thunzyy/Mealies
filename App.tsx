import 'react-native-url-polyfill/auto';
import './global.css';
import { useEffect, useState } from 'react';
import * as SplashScreen from 'expo-splash-screen';
import { AppState, StatusBar } from 'react-native';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { HeroUINativeProvider } from 'heroui-native/provider';
import { ThemeProvider, useTheme } from './src/theme';
import { useReducedMotion } from './src/hooks/useReducedMotion';
import { trackReviewUsage } from './src/lib/storeReview';
import { installNotificationHandler } from './src/lib/notifications/service';

installNotificationHandler();
import { AuthProvider } from './src/context/AuthContext';
import { FavoritesProvider } from './src/context/FavoritesContext';
import RootNavigator from './src/navigation/RootNavigator';
import { PushProvider } from './src/context/PushContext';
import { initI18n, syncDeviceLanguage } from './src/i18n';
import CloudflareSessionProvider from './src/components/CloudflareSessionProvider';
import AppAlertProvider from './src/components/AppAlertProvider';
import CookActivityScope from './src/components/CookActivityScope';
import { CatalogueProvider } from './src/context/CatalogueContext';

// Keep the native splash until the themed tree can draw its first frame.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function App() {
  useEffect(trackReviewUsage, []);
  const reducedMotion = useReducedMotion();
  const [i18nReady, setI18nReady] = useState(false);

  // Resources are bundled JSON (no network dependency) and the only async
  // step is an AsyncStorage read for a saved language preference, so this
  // resolves near-instantly -- still gated so no screen renders with
  // untranslated keys for a frame before i18n finishes initializing.
  // initI18n() is written to never reject, but this .catch() is a second
  // line of defense: since the entire app's first render is gated on this
  // promise settling, letting it hang or reject unhandled would mean a
  // permanent blank screen for every user, not just a missing translation.
  useEffect(() => {
    initI18n()
      .then(() => setI18nReady(true))
      .catch(() => setI18nReady(true));
  }, []);
  useEffect(() => {
    if (!i18nReady) return;
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void syncDeviceLanguage().catch(() => undefined);
    });
    return () => subscription.remove();
  }, [i18nReady]);

  if (!i18nReady) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <ThemeProvider>
      <HeroUINativeProvider config={{ animation: reducedMotion ? 'disable-all' : undefined, textProps: { allowFontScaling: true }, textInputProps: { allowFontScaling: true } }}>
      <AppAlertProvider>
      <CloudflareSessionProvider>
      <CatalogueProvider>
      <AuthProvider>
        <FavoritesProvider>
          <SplashGate />
          <CookActivityScope />
          <ThemedStatusBar />
          <PushProvider><RootNavigator /></PushProvider>
        </FavoritesProvider>
      </AuthProvider>
      </CatalogueProvider>
      </CloudflareSessionProvider>
      </AppAlertProvider>
      </HeroUINativeProvider>
      </ThemeProvider>
    </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function ThemedStatusBar() {
  const { theme } = useTheme();
  return <StatusBar barStyle={theme === 'dark' ? 'light-content' : 'dark-content'} />;
}

function SplashGate() {
  useEffect(() => {
    void SplashScreen.hideAsync().catch(() => undefined);
  }, []);
  return null;
}
