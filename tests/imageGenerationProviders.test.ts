import test from 'node:test';
import assert from 'node:assert/strict';
import { buildImageRequest, listModelsRequest, parseImageResponse, parseModels, IMAGE_PROVIDERS, providerNeeds } from '../src/lib/imageGeneration/providers';
import { drawImage, ImageGenerationError } from '../src/lib/imageGeneration/client';
import type { ImageGenerationFailure } from '../src/lib/imageGeneration/errors';
import type { Json, JsonObject } from '../src/lib/imageGeneration/providers';
import { dishPrompt, stepPrompt } from '../src/lib/imageGeneration/prompts';

const KEY = 'sk-test-secret';
const none = new Set<string>();
const JPEG = '/9j/' + 'A'.repeat(40);
const PNG = 'iVBORw0KGgo' + 'A'.repeat(40);
const failed = (code: ImageGenerationFailure) => (error: Error) => error instanceof ImageGenerationError && error.code === code;

test('the image providers are the ones Norish offers for pictures, each with what it needs', () => {
  assert.deepEqual([...IMAGE_PROVIDERS], ['openai', 'azure', 'google', 'ollama', 'lm-studio', 'generic-openai']);
  assert.deepEqual(providerNeeds.openai, { endpoint: false, key: 'required' });
  assert.deepEqual(providerNeeds.azure, { endpoint: true, key: 'required' });
  assert.deepEqual(providerNeeds.google, { endpoint: false, key: 'required' });
  assert.deepEqual(providerNeeds.ollama, { endpoint: true, key: 'optional' });
  assert.deepEqual(providerNeeds['generic-openai'], { endpoint: true, key: 'optional' });
});

test('each provider gets its own request, landscape, with the key only in a header', () => {
  const openai = buildImageRequest({ provider: 'openai', endpoint: '', model: 'gpt-image-2.5-flare' }, KEY, 'a dish', none);
  assert.equal(openai.url, 'https://api.openai.com/v1/images/generations');
  assert.equal(openai.headers.Authorization, `Bearer ${KEY}`);
  assert.deepEqual(openai.body, { model: 'gpt-image-2.5-flare', prompt: 'a dish', n: 1, size: '1536x1024', quality: 'medium', output_format: 'jpeg' });

  const dalle = buildImageRequest({ provider: 'openai', endpoint: '', model: 'dall-e-3' }, KEY, 'a dish', none);
  assert.deepEqual(dalle.body, { model: 'dall-e-3', prompt: 'a dish', n: 1, size: '1792x1024', response_format: 'b64_json' });

  const azure = buildImageRequest({ provider: 'azure', endpoint: 'https://kitchen.openai.azure.com/', model: 'my-image' }, KEY, 'p', none);
  assert.equal(azure.url, 'https://kitchen.openai.azure.com/openai/v1/images/generations?api-version=v1');
  assert.equal(azure.headers['api-key'], KEY);
  assert.equal(azure.headers.Authorization, undefined);

  const google = buildImageRequest({ provider: 'google', endpoint: '', model: 'gemini-3-pro-image' }, KEY, 'p', none);
  assert.equal(google.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3-pro-image:generateContent');
  assert.equal(google.headers['x-goog-api-key'], KEY);
  assert.deepEqual(google.body, { contents: [{ parts: [{ text: 'p' }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '3:2' } } });

  const ollama = buildImageRequest({ provider: 'ollama', endpoint: 'http://192.168.1.20:11434/api/', model: 'x/z-image-turbo' }, '', 'p', none);
  assert.equal(ollama.url, 'http://192.168.1.20:11434/api/generate');
  assert.equal(ollama.headers.Authorization, undefined, 'No key, no Authorization header');
  assert.deepEqual(ollama.body, { model: 'x/z-image-turbo', prompt: 'p', stream: false, width: 1344, height: 896 });

  const studio = buildImageRequest({ provider: 'lm-studio', endpoint: 'http://studio.local:1234', model: 'flux' }, '', 'p', none);
  assert.equal(studio.url, 'http://studio.local:1234/v1/images/generations');
  const generic = buildImageRequest({ provider: 'generic-openai', endpoint: 'https://ai.example/api/v2/', model: 'm' }, KEY, 'p', none);
  assert.equal(generic.url, 'https://ai.example/api/v2/images/generations', 'A path that names its version is used as written');
  assert.equal(generic.headers.Authorization, `Bearer ${KEY}`);
  assert.deepEqual(generic.body, { model: 'm', prompt: 'p', n: 1, size: '1344x896', response_format: 'b64_json' });

  for (const request of [openai, azure, google, ollama, studio, generic]) assert.ok(!request.url.includes(KEY));
});

test('a refused parameter is left out, and a refused size falls back to the square', () => {
  const config = { provider: 'openai' as const, endpoint: '', model: 'gpt-image-2' };
  const body = buildImageRequest(config, KEY, 'p', new Set(['quality', 'output_format'])).body;
  assert.deepEqual(body, { model: 'gpt-image-2', prompt: 'p', n: 1, size: '1536x1024' });
  assert.equal(buildImageRequest(config, KEY, 'p', new Set(['size'])).body.size, '1024x1024');
  const ollama = buildImageRequest({ provider: 'ollama', endpoint: 'http://h:11434', model: 'm' }, '', 'p', new Set(['size'])).body;
  assert.equal(ollama.width, 1024); assert.equal(ollama.height, 1024);
  const google = buildImageRequest({ provider: 'google', endpoint: '', model: 'g' }, KEY, 'p', new Set(['size'])).body;
  assert.deepEqual(google.generationConfig, { responseModalities: ['IMAGE'] });
});

test('each answer gives one base64 image and its type, and an empty answer is refused', () => {
  assert.deepEqual(parseImageResponse('openai', { data: [{ b64_json: JPEG }] }), { base64: JPEG, mimeType: 'image/jpeg' });
  assert.deepEqual(parseImageResponse('generic-openai', { data: [{ b64_json: PNG }] }), { base64: PNG, mimeType: 'image/png' });
  assert.deepEqual(parseImageResponse('google', { candidates: [{ content: { parts: [{ text: 'here' }, { inlineData: { data: PNG, mimeType: 'image/png' } }] } }] }),
    { base64: PNG, mimeType: 'image/png' });
  assert.deepEqual(parseImageResponse('ollama', { images: [JPEG] }), { base64: JPEG, mimeType: 'image/jpeg' });
  assert.deepEqual(parseImageResponse('ollama', { image: PNG, done: true }), { base64: PNG, mimeType: 'image/png' });
  const empties: Json[] = [{ data: [] }, { data: [{ b64_json: '' }] }, {}, { data: [{ b64_json: 'not an image at all' }] }];
  for (const empty of empties) {
    assert.throws(() => parseImageResponse('openai', empty), failed('invalid'));
  }
});

test('the model list keeps image models only where the provider says which they are', () => {
  assert.equal(listModelsRequest({ provider: 'google', endpoint: '', model: '' }, KEY).url, 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000');
  assert.equal(listModelsRequest({ provider: 'ollama', endpoint: 'http://h:11434', model: '' }, '').url, 'http://h:11434/api/tags');
  assert.equal(listModelsRequest({ provider: 'azure', endpoint: 'https://k.openai.azure.com/openai', model: '' }, KEY).url, 'https://k.openai.azure.com/openai/v1/models?api-version=v1');
  assert.deepEqual(parseModels('openai', { data: [{ id: 'gpt-5' }, { id: 'gpt-image-2' }, { id: 'dall-e-3' }, { id: 'chatgpt-image-latest' }, { id: 'whisper-1' }] }),
    ['chatgpt-image-latest', 'dall-e-3', 'gpt-image-2']);
  assert.deepEqual(parseModels('google', { models: [
    { name: 'models/gemini-3-pro-image', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3-pro', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/imagen-4', supportedGenerationMethods: ['predict'] },
  ] }), ['gemini-3-pro-image']);
  assert.deepEqual(parseModels('ollama', { models: [{ name: 'x/z-image-turbo' }, { name: 'llama3' }] }), ['llama3', 'x/z-image-turbo']);
  assert.deepEqual(parseModels('lm-studio', { data: [{ id: 'flux' }] }), ['flux']);
  assert.deepEqual(parseModels('openai', { unexpected: true }), []);
});

function respond(status: number, body: JsonObject) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

test('a 400 naming a parameter retries once without it, and the refusal is remembered for that model', async () => {
  const bodies: JsonObject[] = [];
  const config = { provider: 'generic-openai' as const, endpoint: 'https://ai.example', model: 'remember-me' };
  const image = await drawImage({ config, apiKey: KEY, prompt: 'p', fetchImpl: async (_url, init) => {
    bodies.push(JSON.parse(init.body ?? '{}'));
    return bodies.length === 1 ? respond(422, { detail: "response_format is not supported" }) : respond(200, { data: [{ b64_json: PNG }] });
  } });
  assert.equal(image.mimeType, 'image/png');
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0].response_format, 'b64_json');
  assert.equal(bodies[1].response_format, undefined);
  const openaiBodies: JsonObject[] = [];
  const openai = { provider: 'openai' as const, endpoint: '', model: 'gpt-image-remember' };
  await drawImage({ config: openai, apiKey: KEY, prompt: 'p', fetchImpl: async (_url, init) => {
    openaiBodies.push(JSON.parse(init.body ?? '{}'));
    return openaiBodies.length === 1 ? respond(400, { error: { message: "Unknown parameter: 'quality'." } }) : respond(200, { data: [{ b64_json: JPEG }] });
  } });
  assert.equal(openaiBodies.length, 2);
  assert.equal(openaiBodies[1].quality, undefined);
  assert.equal(openaiBodies[1].output_format, 'jpeg');
  // The next picture for that model leaves it out from the start.
  const later: JsonObject[] = [];
  await drawImage({ config: openai, apiKey: KEY, prompt: 'p', fetchImpl: async (_url, init) => { later.push(JSON.parse(init.body ?? '{}')); return respond(200, { data: [{ b64_json: JPEG }] }); } });
  assert.equal(later.length, 1);
  assert.equal(later[0].quality, undefined);
});

test('failures become a short reason and never carry the server text, which may echo the key', async () => {
  const cases: [number, string, ImageGenerationFailure][] = [
    [401, `invalid key ${KEY}`, 'key'], [403, 'forbidden', 'key'], [429, 'slow down', 'quota'], [404, 'no such model', 'model'],
    [400, 'Your request was rejected by the safety system.', 'refused'], [400, 'bad prompt', 'model'], [503, 'down', 'server'],
  ];
  for (const [status, text, code] of cases) {
    await assert.rejects(drawImage({ config: { provider: 'openai', endpoint: '', model: 'gpt-image-x' + status + code }, apiKey: KEY, prompt: 'p',
      fetchImpl: async () => respond(status, { error: { message: text } }) }), (error: Error) =>
      failed(code)(error) && !error.message.includes(KEY) && !error.message.includes(text));
  }
  await assert.rejects(drawImage({ config: { provider: 'openai', endpoint: '', model: 'g' }, apiKey: KEY, prompt: 'p',
    fetchImpl: async () => { throw new TypeError('Network request failed'); } }), failed('network'));
  const controller = new AbortController();
  const pending = drawImage({ config: { provider: 'openai', endpoint: '', model: 'g' }, apiKey: KEY, prompt: 'p', signal: controller.signal,
    fetchImpl: (_url, init) => new Promise((_resolve, reject) => { init.signal?.addEventListener('abort', () => reject(new Error('aborted'))); }) });
  controller.abort();
  await assert.rejects(pending, failed('cancelled'));
});

test('prompts describe the dish or the step in a realistic photographic style', () => {
  const dish = dishPrompt({ name: 'Tarte aux pommes', description: 'Une tarte fine du dimanche.', ingredients: ['pommes', 'pâte feuilletée', 'pommes', ' '] });
  assert.match(dish, /three-quarter/);
  assert.match(dish, /No people, hands, text, logos, watermarks or packaging/);
  assert.match(dish, /The dish: Tarte aux pommes\. Une tarte fine du dimanche\./);
  assert.match(dish, /Ingredients: pommes, pâte feuilletée$/, 'Names once each, blanks dropped');
  assert.doesNotMatch(dishPrompt({ name: 'Soupe', description: '', ingredients: [] }), /Ingredients/);
  const step = stepPrompt({ name: 'Tarte aux pommes', description: '', ingredients: [] }, 'Étalez la pâte <img src="/api/media/recipes/1/assets/a.jpg"/> sur la plaque.');
  assert.match(step, /while cooking Tarte aux pommes/);
  assert.match(step, /The step: Étalez la pâte sur la plaque\.$/, 'Step photos already in the text are not described');
  assert.ok(dishPrompt({ name: 'x', description: 'y'.repeat(5000), ingredients: [] }).length < 1500);
});
