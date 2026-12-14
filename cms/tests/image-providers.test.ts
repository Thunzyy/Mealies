import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations } from './migrations';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { generationRoutes, getSettings } from '../src/generation';
import { providerRoutes } from '../src/providers';
import { batchRoutes } from '../src/batches';

async function setup(fetchImpl: typeof fetch = fetch) {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default{fetch(){return new Response("test")}}', d1Databases: ['DB'], compatibilityDate: '2026-10-29' }));
  const db = await runtime.getD1Database('DB');
  await applyMigrations(db);
  const request = (path: string, method = 'GET', value?: Parameters<typeof JSON.stringify>[0]) => new Request('http://local/api/admin/' + path, value === undefined ? { method } : { method, body: JSON.stringify(value) });
  const providers = async (path: string, method = 'GET', value?: Parameters<typeof JSON.stringify>[0], actor: 'admin' | 'automation' = 'admin') => (await providerRoutes(request(path, method, value), db, actor, fetchImpl))!;
  const generations = async (path: string, method = 'GET', value?: Parameters<typeof JSON.stringify>[0], actor: 'admin' | 'automation' = 'admin') => (await generationRoutes(request(path, method, value), db, actor, { localExecutor: false }))!;
  const analysis = async (path: string) => (await batchRoutes(request(path), db, 'admin', async () => ''))!;
  return { runtime, db, providers, generations, analysis };
}
const openaiKey = 'sk-test-' + 'x'.repeat(40);
// SAFETY: These tests read JSON responses whose shape the following assertions verify.
const body = async (response: Response | Promise<Response>): Promise<any> => (await response).json();

test('API keys are write-only for the admin and never returned by the CMS', async () => {
  const t = await setup();
  try {
    assert.equal((await t.providers('provider-keys', 'PUT', { provider: 'openai', apiKey: openaiKey }, 'automation')).status, 403);
    assert.equal((await t.providers('provider-keys', 'PUT', { provider: 'openai', apiKey: 'short' })).status, 400);
    assert.equal((await t.providers('provider-keys', 'PUT', { provider: 'openai', apiKey: openaiKey + ' extra' })).status, 400);
    assert.equal((await t.providers('provider-keys', 'PUT', { provider: 'openai', apiKey: openaiKey })).status, 200);
    const listed = await (await t.providers('provider-keys')).text();
    assert.ok(!listed.includes(openaiKey) && !listed.includes('x'.repeat(10)), 'the key never leaves the CMS through the admin API');
    const status = JSON.parse(listed);
    assert.equal(status.openai.configured, true); assert.equal(status.gemini.configured, false);
    assert.equal((await t.providers('provider-keys', 'PUT', { provider: 'openai', apiKey: null })).status, 200);
    assert.equal((await body(t.providers('provider-keys'))).openai.configured, false);
  } finally { await t.runtime.dispose(); }
});

test('the image model list is read from the provider with the stored key', async () => {
  const calls: { url: string; headers: Headers }[] = [];
  const fake: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers) });
    if (String(input).startsWith('https://api.openai.com/')) return Response.json({ data: [{ id: 'gpt-5.5' }, { id: 'gpt-image-2.5-flare' }, { id: 'chatgpt-image-latest' }, { id: 'dall-e-3' }] });
    return Response.json({ models: [
      { name: 'models/gemini-3-pro-image', displayName: 'Gemini 3 Pro Image', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3-pro', displayName: 'Gemini 3 Pro', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/imagen-5', displayName: 'Imagen 5', supportedGenerationMethods: ['predict'] },
    ] });
  };
  const t = await setup(fake);
  try {
    assert.equal((await t.providers('image-models?provider=openai')).status, 409, 'no key yet');
    await t.providers('provider-keys', 'PUT', { provider: 'openai', apiKey: openaiKey });
    await t.providers('provider-keys', 'PUT', { provider: 'gemini', apiKey: 'AIza' + 'y'.repeat(35) });
    assert.deepEqual((await body(t.providers('image-models?provider=openai'))).models.map((model: { id: string }) => model.id), ['chatgpt-image-latest', 'gpt-image-2.5-flare']);
    assert.equal(calls[0].headers.get('Authorization'), `Bearer ${openaiKey}`);
    assert.deepEqual((await body(t.providers('image-models?provider=gemini'))).models, [{ id: 'gemini-3-pro-image', label: 'Gemini 3 Pro Image' }]);
    assert.equal(calls[1].headers.get('x-goog-api-key'), 'AIza' + 'y'.repeat(35));
    assert.ok(calls.every(call => !call.url.includes('key=')), 'keys travel in headers, never in URLs');
    assert.equal((await t.providers('image-models?provider=openai', 'GET', undefined, 'automation')).status, 403);
  } finally { await t.runtime.dispose(); }
});

test('the relay receives the chosen image provider, model and key only when a job is claimed', async () => {
  const t = await setup();
  try {
    const { settings } = await getSettings(t.db);
    assert.equal(settings.imageProvider, 'codex');
    assert.equal((await t.generations('settings', 'PUT', { revision: 0, settings: { ...settings, imageProvider: 'openai', imageModel: '' } })).status, 400, 'an API provider needs a model');
    assert.equal((await t.generations('settings', 'PUT', { revision: 0, settings: { ...settings, imageProvider: 'openai', imageModel: 'gpt-image-2.5-flare' } })).status, 200);
    const entry = { id: 'tofu', kind: 'food', status: 'draft', image: null, translations: { fr: { label: 'Tofu', aliases: [] } } };
    await t.db.prepare('INSERT INTO entries(id,revision,document,updated_at) VALUES(?,1,?,?)').bind(entry.id, JSON.stringify(entry), new Date().toISOString()).run();
    assert.equal((await t.generations('generations', 'POST', { entryId: 'tofu', expectedRevision: 1 })).status, 201);
    assert.equal((await body(t.generations('generations/claim', 'POST', {}, 'automation'))).job, null, 'without a key the job stays queued');
    const waiting = await body(await t.generations('generations'));
    assert.equal(waiting.relay.keyMissing, true); assert.equal(waiting.relay.provider, 'openai');
    await t.providers('provider-keys', 'PUT', { provider: 'openai', apiKey: openaiKey });
    const { job } = await body(await t.generations('generations/claim', 'POST', {}, 'automation'));
    assert.equal(job.entry_id, 'tofu'); assert.equal(job.provider, 'openai'); assert.equal(job.model, 'gpt-image-2.5-flare'); assert.equal(job.apiKey, openaiKey);
    assert.ok(!JSON.stringify(await body(t.generations('generations'))).includes(openaiKey), 'the job list never shows the key');
    assert.equal((await t.generations(`generations/${job.id}`, 'PATCH', { action: 'fail', leaseToken: job.lease_token, errorCode: 'provider_failed' }, 'automation')).status, 200);
  } finally { await t.runtime.dispose(); }
});

test('Codex jobs keep working without any API key', async () => {
  const t = await setup();
  try {
    const entry = { id: 'miso', kind: 'food', status: 'draft', image: null, translations: { fr: { label: 'Miso', aliases: [] } } };
    await t.db.prepare('INSERT INTO entries(id,revision,document,updated_at) VALUES(?,1,?,?)').bind(entry.id, JSON.stringify(entry), new Date().toISOString()).run();
    await t.generations('generations', 'POST', { entryId: 'miso', expectedRevision: 1 });
    const { job } = await body(await t.generations('generations/claim', 'POST', {}, 'automation'));
    assert.equal(job.provider, 'codex'); assert.equal(job.apiKey, undefined);
  } finally { await t.runtime.dispose(); }
});

test('anthropic key is write-only', async () => {
  const t = await setup();
  try {
    const key = 'sk-ant-' + 'z'.repeat(40);
    assert.equal((await t.providers('provider-keys', 'PUT', { provider: 'anthropic', apiKey: key })).status, 200);
    const listed = await (await t.providers('provider-keys')).text();
    assert.ok(!listed.includes(key) && !listed.includes('z'.repeat(10)));
    assert.equal(JSON.parse(listed).anthropic.configured, true);
  } finally { await t.runtime.dispose(); }
});

test('analysis-models lists provider models', async () => {
  const calls: { url: string; headers: Headers }[] = [];
  const fake: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers) });
    const url = String(input);
    if (url.startsWith('https://api.openai.com/')) return Response.json({ data: [{ id: 'gpt-5.5' }, { id: 'o4-mini' }, { id: 'gpt-image-2' }, { id: 'gpt-realtime' }, { id: 'omni-moderation-latest' }, { id: 'text-embedding-3' }] });
    if (url.startsWith('https://api.anthropic.com/')) return Response.json({ data: [{ id: 'claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5' }] });
    return Response.json({ models: [
      { name: 'models/gemini-3-pro', displayName: 'Gemini 3 Pro', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3-pro-image', displayName: 'Gemini 3 Pro Image', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/embed', displayName: 'Embed', supportedGenerationMethods: ['embedContent'] },
    ] });
  };
  const t = await setup(fake);
  try {
    const route = async (path: string) => (await batchRoutes(new Request('http://local/api/admin/' + path), t.db, 'admin', async () => '', fake))!;
    assert.equal((await route('analysis-models?provider=anthropic')).status, 409, 'no key yet');
    for (const [provider, apiKey] of [['openai', openaiKey], ['anthropic', 'sk-ant-' + 'z'.repeat(40)], ['gemini', 'AIza' + 'y'.repeat(35)]]) await t.providers('provider-keys', 'PUT', { provider, apiKey });
    const ids = async (provider: string) => (await body(route('analysis-models?provider=' + provider))).models.map((model: { id: string }) => model.id);
    assert.deepEqual(await ids('openai'), ['gpt-5.5', 'o4-mini']);
    assert.deepEqual(await ids('anthropic'), ['claude-sonnet-5-5']);
    assert.deepEqual(await ids('gemini'), ['gemini-3-pro']);
    assert.equal(calls[1].headers.get('x-api-key'), 'sk-ant-' + 'z'.repeat(40));
    assert.equal(calls[1].headers.get('anthropic-version'), '2023-06-01');
    assert.ok(calls.every(call => !call.url.includes('key=')));
    assert.equal((await route('analysis-models?provider=nope')).status, 400);
    assert.deepEqual(await body(route('analysis-models')), { models: [], updatedAt: null });
    const { settings } = await getSettings(t.db);
    const seen = '2026-12-05T10:00:00.000Z';
    await t.db.prepare('INSERT INTO executors(role,last_seen,models) VALUES(?,?,?)').bind(settings.analysisRunner, seen, JSON.stringify([{ id: 'gpt-5.5', label: 'GPT 5.5' }])).run();
    assert.deepEqual(await body(route('analysis-models')), { models: [{ id: 'gpt-5.5', label: 'GPT 5.5' }], updatedAt: seen });
  } finally { await t.runtime.dispose(); }
});
