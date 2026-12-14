import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createImageGenerationStore, DEFAULT_IMAGE_SETTINGS, IMAGE_KEY_NAME, IMAGE_SETTINGS_KEY, imageGenerationReady, readImageSettings,
  type ImageStores,
} from '../src/lib/imageGeneration/settingsStore';

function memory() {
  const preferences = new Map<string, string>();
  const secrets = new Map<string, string>();
  const stores: ImageStores = {
    preferences: { getItem: async key => preferences.get(key) ?? null, setItem: async (key, value) => { preferences.set(key, value); } },
    secrets: { get: async name => secrets.get(name) ?? null, set: async (name, value) => { secrets.set(name, value); }, remove: async name => { secrets.delete(name); } },
  };
  return { stores, preferences, secrets };
}

test('the key goes to the secure store only; the other settings to preferences', async () => {
  const { stores, preferences, secrets } = memory();
  const store = createImageGenerationStore(stores);
  await store.saveSettings({ provider: 'openai', endpoint: '', model: 'gpt-image-2', auto: true });
  await store.saveKey('  sk-secret  ');
  assert.equal(secrets.get(IMAGE_KEY_NAME), 'sk-secret');
  assert.ok(![...preferences.values()].some(value => value.includes('sk-secret')));
  assert.deepEqual(store.getState(), { loaded: true, settings: { provider: 'openai', endpoint: '', model: 'gpt-image-2', auto: true }, hasKey: true });
  assert.equal(await store.readKey(), 'sk-secret');
  await store.saveKey('   ');
  assert.equal(secrets.get(IMAGE_KEY_NAME), 'sk-secret', 'A blank entry never replaces the key');
});

test('changing provider drops the previous key; keeping it keeps the key', async () => {
  const { stores, secrets } = memory();
  const store = createImageGenerationStore(stores);
  await store.saveSettings({ provider: 'openai', endpoint: '', model: 'gpt-image-2', auto: true });
  await store.saveKey('sk-openai');
  await store.saveSettings({ provider: 'openai', endpoint: '', model: 'gpt-image-2.5-flare', auto: false });
  assert.equal(store.getState().hasKey, true);
  await store.saveSettings({ provider: 'google', endpoint: '', model: '', auto: false });
  assert.equal(secrets.has(IMAGE_KEY_NAME), false);
  assert.equal(store.getState().hasKey, false);
  await store.saveKey('g-key'); await store.removeKey();
  assert.equal(store.getState().hasKey, false);
});

test('settings reload from storage and a damaged entry falls back to the defaults', async () => {
  const { stores, preferences, secrets } = memory();
  preferences.set(IMAGE_SETTINGS_KEY, JSON.stringify({ provider: 'ollama', endpoint: 'http://192.168.1.20:11434', model: 'x/z-image-turbo', auto: false }));
  secrets.set(IMAGE_KEY_NAME, 'k');
  const store = createImageGenerationStore(stores);
  await store.load();
  assert.deepEqual(store.getState().settings, { provider: 'ollama', endpoint: 'http://192.168.1.20:11434', model: 'x/z-image-turbo', auto: false });
  assert.deepEqual(readImageSettings('{not json'), DEFAULT_IMAGE_SETTINGS);
  assert.deepEqual(readImageSettings(JSON.stringify({ provider: 'anthropic', model: 3 })), { provider: null, endpoint: '', model: '', auto: false });
});

test('ready to draw only with a provider, a model, the endpoint and key it needs', () => {
  const base = { endpoint: '', model: 'm', auto: true };
  assert.equal(imageGenerationReady({ ...base, provider: null }, true), false);
  assert.equal(imageGenerationReady({ ...base, provider: 'openai' }, false), false);
  assert.equal(imageGenerationReady({ ...base, provider: 'openai' }, true), true);
  assert.equal(imageGenerationReady({ ...base, provider: 'openai', model: ' ' }, true), false);
  assert.equal(imageGenerationReady({ ...base, provider: 'azure' }, true), false, 'Azure needs its resource endpoint');
  assert.equal(imageGenerationReady({ ...base, provider: 'azure', endpoint: 'https://k.openai.azure.com' }, true), true);
  assert.equal(imageGenerationReady({ ...base, provider: 'ollama', endpoint: 'http://192.168.1.20:11434' }, false), true, 'A local server needs no key');
  assert.equal(imageGenerationReady({ ...base, provider: 'ollama', endpoint: 'ftp://nas' }, false), false);
});

test('a different server of the same provider never inherits its key', async () => {
  const { stores } = memory();
  const store = createImageGenerationStore(stores);
  const local = { ...DEFAULT_IMAGE_SETTINGS, provider: 'ollama' as const, model: 'image', endpoint: 'http://first' };
  await store.saveSettings(local);
  await store.saveKey('test');
  await store.saveSettings({ ...local, endpoint: 'http://second' });
  assert.equal(store.getState().hasKey, false);
  assert.equal(await store.readKey(), '');
});

test('automatic photos require an explicit choice and preserve a saved opt-in', () => {
  assert.equal(DEFAULT_IMAGE_SETTINGS.auto, false);
  assert.equal(readImageSettings(null).auto, false);
  assert.equal(readImageSettings('{"provider":"openai"}').auto, false);
  assert.equal(readImageSettings('{"auto":"true"}').auto, false);
  assert.equal(readImageSettings('{"auto":true}').auto, true);
});
