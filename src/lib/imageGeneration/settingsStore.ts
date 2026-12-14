import { z } from 'zod';
import { IMAGE_PROVIDERS, providerNeeds, type ImageProvider, type ImageProviderConfig } from './providers';

/**
 * Image generation settings of this device. The API key is the user's own provider key: it lives in
 * the secure store only, never in AsyncStorage, and is kept on sign-out like the device's other settings.
 */
export interface ImageGenerationSettings {
  provider: ImageProvider | null;
  endpoint: string;
  model: string;
  /** Draw a photo on its own for a new recipe that has none. */
  auto: boolean;
}

export const DEFAULT_IMAGE_SETTINGS: ImageGenerationSettings = { provider: null, endpoint: '', model: '', auto: false };
export const IMAGE_SETTINGS_KEY = 'mealie_go.image_generation.v1';
export const IMAGE_KEY_NAME = 'mealie_go.image_generation_key';

export interface PreferenceStorage { getItem: (key: string) => Promise<string | null>; setItem: (key: string, value: string) => Promise<void> }
export interface SecretStorage { get: (name: string) => Promise<string | null>; set: (name: string, value: string) => Promise<void>; remove: (name: string) => Promise<void> }
export interface ImageStores { preferences: PreferenceStorage; secrets: SecretStorage }

const stored = z.object({
  provider: z.enum(IMAGE_PROVIDERS).nullable().catch(null),
  endpoint: z.string().catch(''),
  model: z.string().catch(''),
  auto: z.boolean().catch(false),
});

export function readImageSettings(text: string | null): ImageGenerationSettings {
  if (!text) return DEFAULT_IMAGE_SETTINGS;
  try {
    const parsed = stored.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : DEFAULT_IMAGE_SETTINGS;
  } catch {
    return DEFAULT_IMAGE_SETTINGS;
  }
}

/** An endpoint the app can call: http(s) with a host. Local servers (Ollama, LM Studio) are often plain http. */
export function validEndpoint(endpoint: string) {
  try {
    const url = new URL(endpoint.trim());
    return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname);
  } catch {
    return false;
  }
}

/** Ready to draw: a provider, a model, its endpoint when it needs one and its key when it requires one. */
export function imageGenerationReady(settings: ImageGenerationSettings, hasKey: boolean): settings is ImageGenerationSettings & { provider: ImageProvider } {
  if (!settings.provider || !settings.model.trim()) return false;
  const needs = providerNeeds[settings.provider];
  if (needs.endpoint && !validEndpoint(settings.endpoint)) return false;
  return needs.key === 'optional' || hasKey;
}

export function providerConfig(settings: ImageGenerationSettings & { provider: ImageProvider }): ImageProviderConfig {
  return { provider: settings.provider, endpoint: settings.endpoint.trim(), model: settings.model.trim() };
}

export interface ImageGenerationState { loaded: boolean; settings: ImageGenerationSettings; hasKey: boolean }

/** One shared copy of the settings for every screen: Settings writes, the editor and the photo menu read. */
export function createImageGenerationStore(stores: ImageStores) {
  let state: ImageGenerationState = { loaded: false, settings: DEFAULT_IMAGE_SETTINGS, hasKey: false };
  let loading: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  const publish = (next: ImageGenerationState) => { state = next; listeners.forEach(listener => listener()); };

  const load = () => {
    loading ??= Promise.all([
      stores.preferences.getItem(IMAGE_SETTINGS_KEY).catch(() => null),
      stores.secrets.get(IMAGE_KEY_NAME).catch(() => null),
    ]).then(([text, key]) => publish({ loaded: true, settings: readImageSettings(text), hasKey: Boolean(key) }));
    return loading;
  };

  return {
    getState: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    load,
    /** Another provider never inherits the previous one's key (as in Norish). */
    async saveSettings(next: ImageGenerationSettings) {
      await load();
      const changedProvider = next.provider !== state.settings.provider || next.endpoint.trim() !== state.settings.endpoint.trim();
      await stores.preferences.setItem(IMAGE_SETTINGS_KEY, JSON.stringify(next));
      if (changedProvider && state.hasKey) await stores.secrets.remove(IMAGE_KEY_NAME);
      publish({ loaded: true, settings: next, hasKey: changedProvider ? false : state.hasKey });
    },
    async saveKey(key: string) {
      const trimmed = key.trim();
      if (!trimmed) return;
      await stores.secrets.set(IMAGE_KEY_NAME, trimmed);
      publish({ ...state, hasKey: true });
    },
    async removeKey() {
      await stores.secrets.remove(IMAGE_KEY_NAME);
      publish({ ...state, hasKey: false });
    },
    /** The key itself is read only when a request is about to leave, never kept in screen state. */
    readKey: async () => (await stores.secrets.get(IMAGE_KEY_NAME).catch(() => null)) ?? '',
  };
}
