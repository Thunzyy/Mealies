import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import * as FileSystem from 'expo-file-system/legacy';
import { fetch as expoFetch } from 'expo/fetch';
import { drawImage, listImageModels, type FetchLike } from './client';
import { createModelCatalog } from './modelCatalog';
import { ImageGenerationError } from './errors';
import type { DrawnImage, ImageProviderConfig } from './providers';
import { createImageGenerationStore, imageGenerationReady, providerConfig } from './settingsStore';

/** The device's image generation settings; the key goes to the keychain / keystore only. */
export const imageGeneration = createImageGenerationStore({
  preferences: AsyncStorage,
  secrets: {
    get: name => SecureStore.getItemAsync(name),
    set: (name, value) => SecureStore.setItemAsync(name, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }),
    remove: name => SecureStore.deleteItemAsync(name),
  },
});

// Provider calls go straight from the phone to the provider the user chose, with the user's own key.
const providerFetch: FetchLike = (url, init) => expoFetch(url, init);

export function useImageGeneration() {
  useEffect(() => { void imageGeneration.load(); }, []);
  const state = useSyncExternalStore(imageGeneration.subscribe, imageGeneration.getState);
  return { ...state, ready: imageGenerationReady(state.settings, state.hasKey) };
}

const EXTENSION = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } satisfies Record<DrawnImage['mimeType'], string>;

/** Draws with the saved settings and writes the picture to the cache; Mealie uploads need a file URI with its extension. */
export async function drawPictureFile(prompt: string, signal: AbortSignal): Promise<string> {
  await imageGeneration.load();
  const { settings } = imageGeneration.getState();
  const apiKey = await imageGeneration.readKey();
  if (!imageGenerationReady(settings, Boolean(apiKey))) throw new ImageGenerationError('setup');
  const image = await drawImage({ config: providerConfig(settings), apiKey, prompt, signal, fetchImpl: providerFetch });
  if (signal.aborted) throw new ImageGenerationError('cancelled');
  const uri = `${FileSystem.cacheDirectory}generated-${Date.now().toString(36)}.${EXTENSION[image.mimeType]}`;
  await FileSystem.writeAsStringAsync(uri, image.base64, { encoding: FileSystem.EncodingType.Base64 });
  return uri;
}

export function discardPictureFile(uri: string) {
  FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
}

/** Models for the settings being edited: the key typed now, or the saved one for the same provider. */
export async function listModelsFor(config: ImageProviderConfig, typedKey: string | null, signal?: AbortSignal) {
  const snapshot = imageGeneration.getState();
  const { settings } = snapshot;
  if (typedKey === null && (settings.provider !== config.provider || settings.endpoint.trim() !== config.endpoint)) {
    throw new ImageGenerationError('setup');
  }
  const key = typedKey ?? await imageGeneration.readKey();
  if (typedKey === null && snapshot !== imageGeneration.getState()) throw new ImageGenerationError('cancelled');
  return listImageModels(config, key, providerFetch, signal);
}

export const savedModelCatalog = createModelCatalog(listModelsFor);

export async function warmImageModels() {
  await imageGeneration.load();
  await savedModelCatalog.preload(imageGeneration.getState());
}
