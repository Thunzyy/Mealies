import { useSyncExternalStore } from 'react';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { z } from 'zod';
import { pushServerUrl } from './contract';

const storageKey = 'mealie_mobile.push_relay.v1';
const buildSetting = z.string().safeParse(Constants.expoConfig?.extra?.pushRelayUrl);
/** The relay chosen at build time (the public relay unless a fork sets MEALIE_PUSH_RELAY_URL). */
export const defaultPushRelay = buildSetting.success ? pushServerUrl(buildSetting.data, true) : undefined;

type RelayState = { loaded: boolean; url: string | undefined; custom: boolean };
let state: RelayState = { loaded: false, url: defaultPushRelay, custom: false };
const listeners = new Set<() => void>();
let loading: Promise<void> | undefined;

function publish(next: RelayState) {
  state = next;
  for (const listener of listeners) listener();
}

/** Relay requests carry credentials even when the Mealie instance is on the LAN. */
export function pushRelayUrl(value: string) {
  return pushServerUrl(value.trim(), true);
}

export function activePushRelay() {
  return state.url;
}

export function loadPushRelay() {
  loading ??= AsyncStorage.getItem(storageKey).then(saved => {
    // Keep an old HTTP choice visible but blocked, never silently send its data to another relay.
    const custom = saved ? pushServerUrl(saved) : undefined;
    publish({ loaded: true, url: custom ?? defaultPushRelay, custom: custom !== undefined });
  }, () => publish({ ...state, loaded: true }));
  return loading;
}

/**
 * Switches relay. `leaveCurrent` runs first, while the current relay is still active,
 * so the phone's installation there is revoked before the new one is used.
 * `null` returns to the build's relay.
 */
export async function savePushRelay(value: string | null, leaveCurrent: () => Promise<void>) {
  const url = value === null ? undefined : pushRelayUrl(value);
  if (value !== null && !url) throw new Error('Invalid relay URL');
  const next = url ?? defaultPushRelay;
  if (next === state.url && (url !== undefined) === state.custom) return;
  await leaveCurrent().catch(() => {});
  if (url && url !== defaultPushRelay) await AsyncStorage.setItem(storageKey, url);
  else await AsyncStorage.removeItem(storageKey);
  publish({ loaded: true, url: next, custom: url !== undefined && url !== defaultPushRelay });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function usePushRelay() {
  return useSyncExternalStore(subscribe, () => state);
}
