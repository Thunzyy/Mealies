import AsyncStorage from '@react-native-async-storage/async-storage';
import * as StoreReview from 'expo-store-review';
import { AppState, Linking, Platform } from 'react-native';
import { navigationRef } from '../navigation/navigationRef';
import { alertController } from './appAlert';
import { createReviewUsage } from './reviewUsage';

const usage = createReviewUsage(AsyncStorage);
let prompt: ReturnType<typeof setTimeout> | undefined;

export function trackReviewUsage() {
  const change = (state: string | null) => {
    if (state !== 'active') clearTimeout(prompt);
    void usage.setActive(state === 'active');
  };
  change(AppState.currentState ?? null);
  const listener = AppState.addEventListener('change', change);
  const timer = setInterval(usage.checkpoint, 60_000);
  return () => {
    clearInterval(timer);
    listener.remove();
    change(null);
  };
}

/** Wait for the guide to dismiss or checkout to settle. Never follow the user into a new task. */
export function reviewAfterCompletion(routeKey: string, stillDone: () => boolean) {
  if (AppState.currentState !== 'active') return;
  clearTimeout(prompt);
  prompt = setTimeout(() => {
    const safe = () => AppState.currentState === 'active' && navigationRef.isReady()
      && navigationRef.getCurrentRoute()?.key === routeKey && !alertController.getSnapshot().alert && stillDone();
    void usage.completed(safe, StoreReview.isAvailableAsync, StoreReview.requestReview);
  }, 1200);
}

export async function openReviewPage() {
  clearTimeout(prompt);
  await Linking.openURL(Platform.OS === 'ios'
    ? 'https://apps.apple.com/app/id6841128239?action=write-review'
    : 'https://play.google.com/store/apps/details?id=fr.pgnrd.mealiemobile');
  await usage.manualReview();
}
