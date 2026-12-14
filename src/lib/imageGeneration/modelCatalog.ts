import { ImageGenerationError } from './errors';
import { imageGenerationReady, providerConfig, type ImageGenerationState } from './settingsStore';
import type { ImageProviderConfig } from './providers';

export type ModelResult = { status: 'ready'; models: string[] } | { status: 'failed'; reason: string };

export async function discoverModels(request: Promise<string[]>): Promise<ModelResult> {
  try {
    const found = await request;
    return { status: 'ready', models: [...new Set(found.filter(id => id.trim()))] };
  } catch (error) {
    return { status: 'failed', reason: error instanceof ImageGenerationError ? error.code : 'network' };
  }
}

// The store publishes a new snapshot on every settings or key change, even
// when replacing one saved key with another for the same provider.
export function createModelCatalog(list: (config: ImageProviderConfig, key: null | '') => Promise<string[]>) {
  let snapshot: ImageGenerationState | undefined;
  let pending: Promise<ModelResult> | undefined;
  let cached: ModelResult | undefined;
  let expires = 0;
  const peek = (state: ImageGenerationState) => snapshot === state ? cached : undefined;

  function preload(state: ImageGenerationState, retry = false) {
    const { settings, hasKey } = state;
    if (!state.loaded || !imageGenerationReady(settings, hasKey)) return;
    if (snapshot === state) {
      if (pending) return pending;
      if (!retry && cached && Date.now() < expires) return Promise.resolve(cached);
    } else {
      snapshot = state;
      cached = undefined;
    }
    const request = discoverModels(list(providerConfig(settings), hasKey ? null : ''));
    pending = request;
    void request.then(result => {
      if (pending !== request) return;
      pending = undefined;
      cached = result;
      expires = Date.now() + (result.status === 'ready' ? 300_000 : 5_000);
    });
    return request;
  }

  return { peek, preload };
}
