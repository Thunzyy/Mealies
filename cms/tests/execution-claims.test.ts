import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations } from './migrations';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { claimImageJob, defaultSettings, generationRoutes, queueImage, touchExecutor } from '../src/generation';
import { batchRoutes, claimAnalysisJob } from '../src/batches';
import { normalizeCatalogueName } from '../../shared/catalogue-contract/contract';

const openaiKey = 'sk-test-' + 'x'.repeat(40);
const anthropicKey = 'sk-ant-' + 'z'.repeat(40);
const models = [{ id: 'gpt-6-luna', label: 'GPT-6-Luna' }];

async function setup() {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default{fetch(){return new Response("test")}}', d1Databases: ['DB'], compatibilityDate: '2026-10-29' }));
  const db = await runtime.getD1Database('DB');
  await applyMigrations(db);
  const settings = async (extra: Partial<typeof defaultSettings>) => {
    await db.prepare('INSERT INTO settings VALUES(1,1,?) ON CONFLICT(id) DO UPDATE SET document=excluded.document').bind(JSON.stringify({ ...defaultSettings, ...extra })).run();
  };
  const key = async (provider: string, apiKey: string) => {
    await db.prepare('INSERT INTO provider_keys(provider,api_key,updated_at) VALUES(?,?,?) ON CONFLICT(provider) DO UPDATE SET api_key=excluded.api_key').bind(provider, apiKey, new Date().toISOString()).run();
  };
  const entry = async (id: string) => {
    await db.prepare('INSERT INTO entries(id,revision,document,updated_at) VALUES(?,1,?,?)').bind(id, JSON.stringify({ id, kind: 'food', status: 'draft', image: null, translations: { fr: { label: id, aliases: [] } } }), new Date().toISOString()).run();
    assert.ok((await queueImage(db, id, 1)).id);
  };
  const contribution = async (name: string) => {
    await db.prepare('INSERT INTO contributions(name,normalized_name,language,kind,created_at) VALUES(?,?,?,?,?)').bind(name, normalizeCatalogueName(name), 'fr', 'food', new Date().toISOString()).run();
  };
  const generations = async (path: string, method: string, value?: Parameters<typeof JSON.stringify>[0]) =>
    (await generationRoutes(new Request('http://local/api/admin/' + path, value === undefined ? { method } : { method, body: JSON.stringify(value) }), db, method === 'GET' ? 'admin' : 'automation', { localExecutor: false }))!;
  const batches = async (path: string, method: string, value: Parameters<typeof JSON.stringify>[0] = {}, actor: 'admin' | 'automation' = 'automation') =>
    (await batchRoutes(new Request('http://local/api/admin/contribution-batches' + path, { method }), db, actor, async () => JSON.stringify(value)))!;
  const imageClaim = async (value: Parameters<typeof JSON.stringify>[0] = {}): Promise<any> => (await (await generations('generations/claim', 'POST', value)).json<{ job: any }>()).job;
  const analysisClaim = async (value: Parameters<typeof JSON.stringify>[0] = { models }): Promise<any> => (await (await batches('/claim', 'POST', value)).json<{ job: any }>()).job;
  const createBatch = async () => { const response = await batches('', 'POST', {}, 'admin'); assert.equal(response.status, 201); return (await response.json<{ id: string }>()).id; };
  const batchRow = async (id: string) => db.prepare('SELECT runner,provider,model,effort,status FROM contribution_batches WHERE id=?').bind(id).first();
  const executor = async (role: string) => db.prepare('SELECT last_seen,models,protocol FROM executors WHERE role=?').bind(role).first<{ last_seen: string; models: string; protocol: number }>();
  return { runtime, db, settings, key, entry, contribution, generations, batches, imageClaim, analysisClaim, createBatch, batchRow, executor };
}

test('pc relay gets nothing when images run in the CMS', async () => {
  const t = await setup();
  try {
    await t.settings({ imageRunner: 'cms', imageProvider: 'openai', imageModel: 'gpt-image-2.5-flare' });
    await t.key('openai', openaiKey);
    await t.entry('tofu');
    assert.equal(await t.imageClaim({}), null, 'old relay');
    assert.equal(await t.imageClaim({ role: 'pc', protocol: 2 }), null, 'new pc relay');
    assert.equal(await t.imageClaim({ role: 'server', protocol: 2 }), null, 'server executor');
    await assert.rejects(t.generations('generations/claim', 'POST', { role: 'cms', protocol: 2 }), /server|pc/, 'cms is never claimed over HTTP');
    const before = Date.now();
    const job = await claimImageJob(t.db, { role: 'cms', protocol: 2 }, 300000);
    assert.ok(job);
    assert.equal(job.entry_id, 'tofu'); assert.equal(job.provider, 'openai'); assert.equal(job.apiKey, openaiKey);
    const lease = await t.db.prepare('SELECT lease_expires_at,runner FROM generation_jobs WHERE id=?').bind(job.id).first<{ lease_expires_at: string; runner: string }>();
    assert.ok(Date.parse(lease!.lease_expires_at) >= before + 290000, 'the CMS lease covers its longer run');
    assert.equal(lease!.runner, 'cms');
  } finally { await t.runtime.dispose(); }
});

test('cms claim waits while a pc job is running', async () => {
  const t = await setup();
  try {
    await t.entry('tofu'); await t.entry('miso');
    const pcJob = await t.imageClaim({});
    assert.equal(pcJob.provider, 'codex');
    await t.settings({ imageRunner: 'cms', imageProvider: 'openai', imageModel: 'gpt-image-2.5-flare' });
    await t.key('openai', openaiKey);
    assert.equal(await claimImageJob(t.db, { role: 'cms', protocol: 2 }, 300000), null, 'one running job at a time, whoever runs it');
    assert.equal((await t.generations(`generations/${pcJob.id}`, 'PATCH', { action: 'heartbeat', leaseToken: pcJob.lease_token })).status, 200, 'the pc job keeps running');
    assert.equal((await t.generations(`generations/${pcJob.id}`, 'PATCH', { action: 'fail', leaseToken: pcJob.lease_token, errorCode: 'codex_failed' })).status, 200);
    const cmsJob = await claimImageJob(t.db, { role: 'cms', protocol: 2 }, 300000);
    assert.equal(cmsJob?.entry_id, 'miso');
  } finally { await t.runtime.dispose(); }
});

test('old relay without role or protocol gets no API analysis but still gets images', async () => {
  const t = await setup();
  try {
    await t.settings({ analysisRunner: 'pc', analysisProvider: 'openai', analysisModel: 'gpt-5' });
    await t.key('openai', openaiKey);
    await t.contribution('Farine');
    const batchId = await t.createBatch();
    await t.entry('tofu');
    assert.equal(await t.analysisClaim({ models }), null);
    assert.equal((await t.db.prepare('SELECT status FROM contribution_batch_items WHERE batch_id=?').bind(batchId).first<{ status: string }>())!.status, 'pending');
    assert.equal((await t.imageClaim({})).entry_id, 'tofu', 'images still flow');
    const job = await t.analysisClaim({ models, role: 'pc', protocol: 2 });
    assert.equal(job.provider, 'openai'); assert.equal(job.model, 'gpt-5'); assert.equal(job.apiKey, openaiKey);
  } finally { await t.runtime.dispose(); }
});

test('a batch keeps its runner and engine after settings change', async () => {
  const t = await setup();
  try {
    await t.settings({ analysisRunner: 'pc', analysisProvider: 'codex', analysisModel: '' });
    await t.contribution('Farine'); await t.contribution('Sucre');
    const batchId = await t.createBatch();
    assert.deepEqual(await t.batchRow(batchId), { runner: 'pc', provider: 'codex', model: '', effort: 'medium', status: 'running' });
    await t.settings({ analysisRunner: 'cms', analysisProvider: 'anthropic', analysisModel: 'claude-sonnet-5-5' });
    await t.key('anthropic', anthropicKey);
    assert.equal(await claimAnalysisJob(t.db, { role: 'cms', protocol: 2 }, 300000), null);
    const job = await t.analysisClaim({ models, role: 'pc', protocol: 2 });
    assert.equal(job.provider, 'codex'); assert.equal(job.apiKey, undefined); assert.equal(job.name, 'Farine');
  } finally { await t.runtime.dispose(); }
});

test('an old batch without provider derives its engine from the model', async () => {
  const t = await setup();
  try {
    await t.settings({ analysisRunner: 'pc', analysisProvider: 'claude', analysisModel: '' });
    await t.contribution('Farine');
    const batchId = await t.createBatch();
    await t.db.prepare("UPDATE contribution_batches SET provider='',model='claude-sonnet-5-5' WHERE id=?").bind(batchId).run();
    const job = await t.analysisClaim({ models });
    assert.equal(job.provider, 'claude'); assert.equal(job.model, 'claude-sonnet-5-5');
  } finally { await t.runtime.dispose(); }
});

test('an old relay never runs Codex for a Claude batch whose model is not claude-', async () => {
  const t = await setup();
  try {
    await t.settings({ analysisRunner: 'pc', analysisProvider: 'claude', analysisModel: '' });
    await t.contribution('Farine');
    const batchId = await t.createBatch();
    assert.equal(await t.analysisClaim({ models }), null, 'protocol 1 would read an empty model as Codex');
    await t.db.prepare("UPDATE contribution_batches SET provider='codex',model='claude-sonnet-5-5' WHERE id=?").bind(batchId).run();
    assert.equal(await t.analysisClaim({ models }), null, 'protocol 1 would read a claude- model as Claude');
    assert.equal((await t.db.prepare('SELECT status FROM contribution_batch_items WHERE batch_id=?').bind(batchId).first<{ status: string }>())!.status, 'pending');
    await t.db.prepare("UPDATE contribution_batches SET provider='claude',model='' WHERE id=?").bind(batchId).run();
    const job = await t.analysisClaim({ models, role: 'pc', protocol: 2 });
    assert.equal(job.provider, 'claude'); assert.equal(job.model, '');
  } finally { await t.runtime.dispose(); }
});

test('an old relay never gets a Grok item, an up-to-date one does', async () => {
  const t = await setup();
  try {
    await t.settings({ analysisRunner: 'pc', analysisProvider: 'grok', analysisModel: '' });
    await t.contribution('Farine');
    await t.createBatch();
    assert.equal(await t.analysisClaim({ models }), null, 'protocol 1 predates Grok');
    const job = await t.analysisClaim({ models, role: 'pc', protocol: 2 });
    assert.equal(job.provider, 'grok');
  } finally { await t.runtime.dispose(); }
});

test('Grok images go only to a relay that announces them, with no key or model', async () => {
  const t = await setup();
  try {
    await t.settings({ imageRunner: 'pc', imageProvider: 'grok', imageModel: '' });
    await t.entry('carotte');
    assert.equal(await t.imageClaim({}), null, 'protocol 1 predates Grok images');
    assert.equal(await t.imageClaim({ role: 'pc', protocol: 2 }), null, 'a relay that does not list Grok');
    assert.equal(await t.imageClaim({ role: 'pc', protocol: 2, imageEngines: ['codex', 'openai', 'gemini'] }), null, 'a relay without the Grok CLI');
    assert.equal((await t.db.prepare("SELECT run_state FROM generation_jobs WHERE entry_id='carotte'").first<{ run_state: string }>())!.run_state, 'queued', 'the job waits instead of failing');
    const job = await t.imageClaim({ role: 'pc', protocol: 2, imageEngines: ['codex', 'grok', 'openai', 'gemini'] });
    assert.equal(job.entry_id, 'carotte'); assert.equal(job.provider, 'grok'); assert.equal(job.model, ''); assert.equal(job.apiKey, undefined);
  } finally { await t.runtime.dispose(); }
});

test('Codex images still go to a relay that does not list its engines', async () => {
  const t = await setup();
  try {
    await t.settings({ imageRunner: 'pc', imageProvider: 'codex', imageModel: '' });
    await t.entry('poireau');
    assert.equal((await t.imageClaim({ role: 'pc', protocol: 2 })).provider, 'codex');
  } finally { await t.runtime.dispose(); }
});

test('retry takes the current settings', async () => {
  const t = await setup();
  try {
    await t.settings({ analysisRunner: 'pc', analysisProvider: 'codex', analysisModel: '' });
    await t.contribution('Farine');
    const batchId = await t.createBatch();
    const job = await t.analysisClaim({ models, role: 'pc', protocol: 2 });
    assert.equal((await t.batches(`/${batchId}/${job.contribution_id}`, 'PATCH', { action: 'fail', leaseToken: job.lease_token, errorCode: 'analysis_failed' })).status, 200);
    await t.settings({ analysisRunner: 'cms', analysisProvider: 'anthropic', analysisModel: 'claude-sonnet-5-5', analysisEffort: 'high' });
    assert.equal((await t.batches(`/${batchId}`, 'PATCH', { action: 'retry' }, 'admin')).status, 200);
    assert.deepEqual(await t.batchRow(batchId), { runner: 'cms', provider: 'anthropic', model: 'claude-sonnet-5-5', effort: 'high', status: 'running' });
    await t.key('anthropic', anthropicKey);
    assert.equal(await t.analysisClaim({ models, role: 'pc', protocol: 2 }), null);
    const retried = await claimAnalysisJob(t.db, { role: 'cms', protocol: 2 }, 300000);
    assert.equal(retried?.provider, 'anthropic'); assert.equal(retried?.apiKey, anthropicKey);
  } finally { await t.runtime.dispose(); }
});

test('claim records presence per role and keeps models per role', async () => {
  const t = await setup();
  try {
    const serverModels = [{ id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' }];
    await t.analysisClaim({ models });
    await t.analysisClaim({ models: serverModels, role: 'server', protocol: 2 });
    assert.equal((await t.executor('pc'))!.models, JSON.stringify(models));
    assert.equal((await t.executor('pc'))!.protocol, 1);
    assert.deepEqual({ ...(await t.executor('server'))!, last_seen: '' }, { last_seen: '', models: JSON.stringify(serverModels), protocol: 2 });
    await t.db.prepare("UPDATE executors SET last_seen='2020-01-01T00:00:00.000Z'").run();
    await t.imageClaim({ role: 'pc', protocol: 2 });
    const pc = (await t.executor('pc'))!;
    assert.notEqual(pc.last_seen, '2020-01-01T00:00:00.000Z');
    assert.equal(pc.models, JSON.stringify(models), 'an image claim keeps the analysis models');
    assert.equal(pc.protocol, 2);
    assert.equal((await t.executor('server'))!.last_seen, '2020-01-01T00:00:00.000Z');
    await touchExecutor(t.db, 'cms');
    assert.equal((await t.executor('cms'))!.models, '[]');
    await touchExecutor(t.db, 'server');
    assert.equal((await t.executor('server'))!.models, JSON.stringify(serverModels), 'a heartbeat keeps stored models');

    // Heartbeats refresh the role that runs the job.
    await t.settings({ analysisRunner: 'server', imageRunner: 'server' });
    await t.contribution('Farine');
    const batchId = await t.createBatch();
    const job = await t.analysisClaim({ models: serverModels, role: 'server', protocol: 2 });
    await t.entry('tofu');
    const image = await t.imageClaim({ role: 'server', protocol: 2 });
    await t.db.prepare("UPDATE executors SET last_seen='2020-01-01T00:00:00.000Z'").run();
    assert.equal((await t.batches(`/${batchId}/${job.contribution_id}`, 'PATCH', { action: 'heartbeat', leaseToken: job.lease_token })).status, 200);
    assert.notEqual((await t.executor('server'))!.last_seen, '2020-01-01T00:00:00.000Z');
    assert.equal((await t.executor('pc'))!.last_seen, '2020-01-01T00:00:00.000Z');
    await t.db.prepare("UPDATE executors SET last_seen='2020-01-01T00:00:00.000Z'").run();
    assert.equal((await t.generations(`generations/${image.id}`, 'PATCH', { action: 'heartbeat', leaseToken: image.lease_token })).status, 200);
    assert.notEqual((await t.executor('server'))!.last_seen, '2020-01-01T00:00:00.000Z');
    assert.equal((await t.executor('pc'))!.last_seen, '2020-01-01T00:00:00.000Z');

    // Presence is shown for the runner chosen in the settings.
    await t.db.prepare("UPDATE executors SET last_seen=? WHERE role='server'").bind(new Date().toISOString()).run();
    // SAFETY: The assertions below verify the JSON shape.
    const relay = (await (await t.generations('generations', 'GET')).json<{ relay: { connected: boolean } }>()).relay;
    assert.equal(relay.connected, true);
    const usage = (await (await t.batches('', 'GET', {}, 'admin')).json<{ usage: { connected: boolean } }>()).usage;
    assert.equal(usage.connected, true);
    await t.settings({ analysisRunner: 'pc', imageRunner: 'pc' });
    assert.equal((await (await t.generations('generations', 'GET')).json<{ relay: { connected: boolean } }>()).relay.connected, false);
    assert.equal((await (await t.batches('', 'GET', {}, 'admin')).json<{ usage: { connected: boolean } }>()).usage.connected, false);
  } finally { await t.runtime.dispose(); }
});

test('analysis job carries the API key only for an API engine', async () => {
  const t = await setup();
  try {
    await t.settings({ analysisRunner: 'pc', analysisProvider: 'claude', analysisModel: '' });
    await t.contribution('Farine');
    await t.createBatch();
    const plain = await t.analysisClaim({ models, role: 'pc', protocol: 2 });
    assert.equal(plain.provider, 'claude'); assert.ok(!('apiKey' in plain));
    await t.db.prepare("UPDATE contribution_batch_items SET status='failed'").run();
    await t.db.prepare("UPDATE contributions SET status='resolved'").run();
    await t.db.prepare("UPDATE contribution_batches SET status='completed'").run();

    await t.settings({ analysisRunner: 'cms', analysisProvider: 'anthropic', analysisModel: 'claude-sonnet-5-5' });
    await t.contribution('Sucre');
    const batchId = await t.createBatch();
    assert.equal(await claimAnalysisJob(t.db, { role: 'cms', protocol: 2 }, 300000), null, 'a missing key leaves the item queued');
    assert.equal((await t.db.prepare('SELECT status FROM contribution_batch_items WHERE batch_id=?').bind(batchId).first<{ status: string }>())!.status, 'pending');
    assert.equal((await t.db.prepare('SELECT COUNT(*) AS n FROM contribution_analysis_runs').first<{ n: number }>())!.n, 1, 'no analysis run is counted');
    await t.key('anthropic', anthropicKey);
    const api = await claimAnalysisJob(t.db, { role: 'cms', protocol: 2 }, 300000);
    assert.equal(api?.provider, 'anthropic'); assert.equal(api?.apiKey, anthropicKey); assert.equal(api?.name, 'Sucre');
  } finally { await t.runtime.dispose(); }
});
