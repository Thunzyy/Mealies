import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { encode } from 'fast-png';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { applyMigrations } from './migrations';
import { claimImageJob, defaultSettings, queueImage } from '../src/generation';
import { batchRoutes } from '../src/batches';
import { sha256 } from '../src/images';
import { analysisPrompt } from '../scripts/analysis-prompt.mjs';
import { ANALYSIS_CRON, IMAGE_CRON, NOTIFICATION_CRON, isRgba512Png, runCmsAnalysis, runCmsImage } from '../src/cms-runner';
import worker, { type Env } from '../src/worker';
import { normalizeCatalogueName } from '../../shared/catalogue-contract/contract';

const openaiKey = 'sk-test-' + 'x'.repeat(40);
const anthropicKey = 'sk-ant-' + 'z'.repeat(40);
const LICENSE = 'Image générée par IA, utilisation soumise aux conditions du fournisseur';
const TRANSFORM = { trim: { mode: 'color', keep: 3 }, width: 460, height: 460, fit: 'pad', background: 'rgba(0,0,0,0)', border: { color: 'rgba(0,0,0,0)', width: 26 } };

const png = (size: number, channels: 3 | 4, depth: 8 | 16 = 8) => new Uint8Array(encode({ width: size, height: size, data: depth === 8 ? new Uint8Array(size * size * channels) : new Uint16Array(size * size * channels), channels, depth }));
const rgba512 = png(512, 4);
const rgb512 = png(512, 3);
const providerPng = png(8, 4);

type Call = { url: string; init: RequestInit };
function recorder(reply: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const call = { url: String(input), init: init ?? {} };
    calls.push(call);
    return reply(call);
  };
  return { calls, fetchImpl };
}
const openaiReply = () => Response.json({ created: 1, data: [{ b64_json: Buffer.from(providerPng).toString('base64') }] });

/** Stand-in for the Images binding: records what it receives and returns a fixed PNG. */
function fakeImages(output: Uint8Array<ArrayBuffer>) {
  type ImageCalls = { input?: Uint8Array; transforms: ImageTransform[]; output?: ImageOutputOptions };
  const seen: ImageCalls = { transforms: [] };
  const binding = {
    input(stream: ReadableStream<Uint8Array>) {
      const read = new Response(stream).arrayBuffer().then(buffer => { seen.input = new Uint8Array(buffer); });
      const transformer = {
        transform(options: ImageTransform) { seen.transforms.push(options); return transformer; },
        async output(options: ImageOutputOptions) {
          await read; seen.output = options;
          return { response: () => new Response(output), contentType: () => 'image/png', image: () => new Response(output).body! };
        },
      };
      return transformer;
    },
  };
  // SAFETY: Only input/transform/output are used by the CMS runner.
  return { seen, binding: binding as ImagesBinding };
}

async function setup(output: Uint8Array<ArrayBuffer> = rgba512) {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default{fetch(){return new Response("test")}}', d1Databases: ['DB'], r2Buckets: ['IMAGES'], compatibilityDate: '2026-10-29' }));
  const bindings = await runtime.getBindings<{ DB: D1Database; IMAGES: R2Bucket }>();
  const db = bindings.DB;
  await applyMigrations(db);
  const images = fakeImages(output);
  const env = { DB: db, IMAGES: bindings.IMAGES, IMAGE_TRANSFORM: images.binding };
  const settings = async (extra: Partial<typeof defaultSettings>) => {
    await db.prepare('INSERT INTO settings VALUES(1,1,?) ON CONFLICT(id) DO UPDATE SET document=excluded.document,revision=settings.revision+1').bind(JSON.stringify({ ...defaultSettings, ...extra })).run();
  };
  const key = async (provider: string, apiKey: string) => {
    await db.prepare('INSERT INTO provider_keys(provider,api_key,updated_at) VALUES(?,?,?) ON CONFLICT(provider) DO UPDATE SET api_key=excluded.api_key').bind(provider, apiKey, new Date().toISOString()).run();
  };
  const entry = async (id: string) => {
    await db.prepare('INSERT INTO entries(id,revision,document,updated_at) VALUES(?,1,?,?)').bind(id, JSON.stringify({ id, kind: 'food', status: 'draft', image: null, translations: { fr: { label: id, aliases: [] } } }), new Date().toISOString()).run();
    const queued = await queueImage(db, id, 1);
    assert.ok(queued.id);
    return queued.id;
  };
  const job = (id: string) => db.prepare('SELECT status,run_state,error_code,image_hash,runner FROM generation_jobs WHERE id=?').bind(id).first<{ status: string; run_state: string; error_code: string | null; image_hash: string | null; runner: string | null }>();
  const document = async (id: string) => JSON.parse((await db.prepare('SELECT document FROM entries WHERE id=?').bind(id).first<{ document: string }>())!.document);
  const contribution = async (name: string) => {
    await db.prepare('INSERT INTO contributions(name,normalized_name,language,kind,created_at) VALUES(?,?,?,?,?)').bind(name, normalizeCatalogueName(name), 'fr', 'food', new Date().toISOString()).run();
  };
  const createBatch = async () => {
    const response = (await batchRoutes(new Request('http://local/api/admin/contribution-batches', { method: 'POST' }), db, 'admin', async () => '{}'))!;
    assert.equal(response.status, 201);
    return (await response.json<{ id: string }>()).id;
  };
  const item = (batchId: string) => db.prepare('SELECT status,decision,reason,entry_id FROM contribution_batch_items WHERE batch_id=?').bind(batchId).first<{ status: string; decision: string | null; reason: string | null; entry_id: string | null }>();
  const cmsSeen = async () => !!(await db.prepare("SELECT 1 FROM executors WHERE role='cms'").first());
  const stored = async () => ({ r2: (await bindings.IMAGES.list()).objects.length, media: (await db.prepare('SELECT COUNT(*) AS n FROM media').first<{ n: number }>())!.n });
  return { runtime, db, env, images, settings, key, entry, job, document, contribution, createBatch, item, cmsSeen, stored };
}

const imageSettings = { imageRunner: 'cms' as const, imageProvider: 'openai' as const, imageModel: 'gpt-image-1' };

test('image in the CMS completes a queued job', async () => {
  const t = await setup();
  try {
    await t.settings(imageSettings);
    await t.key('openai', openaiKey);
    const id = await t.entry('tofu');
    const prompt = (await t.db.prepare('SELECT prompt FROM generation_jobs WHERE id=?').bind(id).first<{ prompt: string }>())!.prompt;
    const { calls, fetchImpl } = recorder(openaiReply);
    assert.equal(await runCmsImage(t.env, { fetchImpl }), 'done');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.openai.com/v1/images/generations');
    assert.equal(calls[0].init.method, 'POST');
    assert.equal(new Headers(calls[0].init.headers).get('Authorization'), `Bearer ${openaiKey}`);
    assert.ok(!calls[0].url.includes(openaiKey), 'the key travels in a header only');
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), { model: 'gpt-image-1', prompt, n: 1, size: '1024x1024', quality: 'medium', background: 'transparent', output_format: 'png' });
    assert.deepEqual(t.images.seen.input, providerPng, 'the base64 image reaches the Images binding as bytes');
    assert.deepEqual(t.images.seen.transforms, [TRANSFORM], 'one transform call, so its options are not merged with another');
    assert.deepEqual(t.images.seen.output, { format: 'image/png' });
    const hash = await sha256(rgba512);
    assert.deepEqual((await t.document('tofu')).image, { hash, provenance: 'ai', source: 'OpenAI API · gpt-image-1', license: LICENSE });
    assert.equal((await t.document('tofu')).status, 'draft');
    const row = (await t.job(id))!;
    assert.equal(row.status, 'completed'); assert.equal(row.image_hash, hash); assert.equal(row.runner, 'cms');
    assert.ok(await t.env.IMAGES.head(`${hash}.png`), 'R2 holds the image');
    assert.equal((await t.db.prepare('SELECT uploaded FROM media WHERE hash=?').bind(hash).first<{ uploaded: number }>())!.uploaded, 1);
    assert.ok(await t.cmsSeen(), 'the CMS records its presence');
  } finally { await t.runtime.dispose(); }
});

test('base64 decodes the same without the native decoder', async () => {
  const t = await setup();
  const native = Object.getOwnPropertyDescriptor(Uint8Array, 'fromBase64');
  try {
    Reflect.deleteProperty(Uint8Array, 'fromBase64');
    await t.settings(imageSettings);
    await t.key('openai', openaiKey);
    await t.entry('tofu');
    assert.equal(await runCmsImage(t.env, { fetchImpl: recorder(openaiReply).fetchImpl }), 'done');
    assert.deepEqual(t.images.seen.input, providerPng);
  } finally { if (native) Object.defineProperty(Uint8Array, 'fromBase64', native); await t.runtime.dispose(); }
});

test('image without alpha or not 512 px fails the header check as invalid_image and stores nothing', async () => {
  const t = await setup(rgb512);
  try {
    await t.settings(imageSettings);
    await t.key('openai', openaiKey);
    const id = await t.entry('tofu');
    const { calls, fetchImpl } = recorder(openaiReply);
    assert.equal(await runCmsImage(t.env, { fetchImpl }), 'failed');
    assert.equal(calls.length, 1);
    assert.deepEqual({ ...(await t.job(id))! }, { status: 'pending', run_state: 'failed', error_code: 'invalid_image', image_hash: null, runner: 'cms' });
    assert.deepEqual(await t.stored(), { r2: 0, media: 0 });
    assert.equal((await t.document('tofu')).image, null);
  } finally { await t.runtime.dispose(); }
});

test('missing Images binding leaves the job queued and makes no request', async () => {
  const t = await setup();
  try {
    await t.settings(imageSettings);
    await t.key('openai', openaiKey);
    const id = await t.entry('tofu');
    const { calls, fetchImpl } = recorder(openaiReply);
    Reflect.deleteProperty(t.env, 'IMAGE_TRANSFORM');
    assert.equal(await runCmsImage(t.env, { fetchImpl }), 'idle');
    assert.equal(calls.length, 0);
    assert.equal((await t.job(id))!.run_state, 'queued');
  } finally { await t.runtime.dispose(); }
});

test('missing key leaves the job queued and makes no request', async () => {
  const t = await setup();
  try {
    await t.settings(imageSettings);
    const id = await t.entry('tofu');
    const { calls, fetchImpl } = recorder(openaiReply);
    assert.equal(await runCmsImage(t.env, { fetchImpl }), 'idle');
    assert.equal(calls.length, 0);
    assert.equal((await t.job(id))!.run_state, 'queued');
    assert.ok(await t.cmsSeen(), 'the CMS is present even while it waits for a key');
  } finally { await t.runtime.dispose(); }
});

test('401 fails the job once and the next run does not retry it', async () => {
  const t = await setup();
  try {
    await t.settings(imageSettings);
    await t.key('openai', openaiKey);
    const id = await t.entry('tofu');
    const { calls, fetchImpl } = recorder(() => Response.json({ error: { message: 'Incorrect API key provided: ' + openaiKey } }, { status: 401 }));
    assert.equal(await runCmsImage(t.env, { fetchImpl }), 'failed');
    assert.deepEqual({ run_state: (await t.job(id))!.run_state, error_code: (await t.job(id))!.error_code }, { run_state: 'failed', error_code: 'provider_failed' });
    assert.equal(await runCmsImage(t.env, { fetchImpl }), 'idle');
    assert.equal(calls.length, 1, 'no second request');
    assert.equal((await t.job(id))!.run_state, 'failed');
    assert.deepEqual(await t.stored(), { r2: 0, media: 0 });
  } finally { await t.runtime.dispose(); }
});

test('bad provider JSON and a timeout fail with their own codes', async () => {
  const t = await setup();
  try {
    await t.settings(imageSettings);
    await t.key('openai', openaiKey);
    const bad = await t.entry('tofu');
    assert.equal(await runCmsImage(t.env, { fetchImpl: recorder(() => Response.json({ data: [] })).fetchImpl }), 'failed');
    assert.equal((await t.job(bad))!.error_code, 'provider_failed');
    const slow = await t.entry('miso');
    const timeout = recorder(() => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); });
    assert.equal(await runCmsImage(t.env, { fetchImpl: timeout.fetchImpl }), 'failed');
    assert.equal((await t.job(slow))!.error_code, 'timeout');
    assert.ok(timeout.calls[0].init.signal instanceof AbortSignal, 'the request carries the 180 s deadline');
  } finally { await t.runtime.dispose(); }
});

test('expired CMS lease fails without retry', async () => {
  const t = await setup();
  try {
    await t.settings(imageSettings);
    await t.key('openai', openaiKey);
    const stale = await t.entry('tofu');
    // A run the Worker did not finish: the job is still running under the CMS, its lease long gone.
    assert.ok(await claimImageJob(t.db, { role: 'cms', protocol: 2 }, 300000));
    await t.db.prepare("UPDATE generation_jobs SET lease_expires_at='2020-01-01T00:00:00.000Z' WHERE id=?").bind(stale).run();
    const { calls, fetchImpl } = recorder(openaiReply);
    assert.equal(await runCmsImage(t.env, { fetchImpl }), 'idle');
    assert.equal(calls.length, 0);
    assert.deepEqual({ run_state: (await t.job(stale))!.run_state, error_code: (await t.job(stale))!.error_code }, { run_state: 'failed', error_code: 'relay_disconnected' });

    // The lease runs out while the provider answers: the late image is not attached.
    const late = await t.entry('miso');
    const expiring = recorder(async () => {
      await t.db.prepare("UPDATE generation_jobs SET lease_expires_at='2020-01-01T00:00:00.000Z' WHERE id=?").bind(late).run();
      return openaiReply();
    });
    assert.equal(await runCmsImage(t.env, { fetchImpl: expiring.fetchImpl }), 'failed');
    assert.equal((await t.job(late))!.error_code, null, 'a lost lease is left to the lease rules, not labelled by the CMS');
    assert.equal((await t.document('miso')).image, null);
    assert.deepEqual(await t.stored(), { r2: 0, media: 0 }, 'nothing written for a job the CMS no longer holds');
    assert.equal(await runCmsImage(t.env, { fetchImpl: expiring.fetchImpl }), 'idle');
    assert.deepEqual({ run_state: (await t.job(late))!.run_state, error_code: (await t.job(late))!.error_code }, { run_state: 'failed', error_code: 'relay_disconnected' });
    assert.equal(expiring.calls.length, 1, 'never retried');
  } finally { await t.runtime.dispose(); }
});

test('an entry edited during generation keeps its edit and frees the queue', async () => {
  const t = await setup();
  try {
    await t.settings(imageSettings);
    await t.key('openai', openaiKey);
    const id = await t.entry('tofu');
    const edited = recorder(async () => {
      await t.db.prepare('UPDATE entries SET revision=2 WHERE id=?').bind('tofu').run();
      return openaiReply();
    });
    assert.equal(await runCmsImage(t.env, { fetchImpl: edited.fetchImpl }), 'failed');
    assert.equal((await t.document('tofu')).image, null);
    const row = (await t.job(id))!;
    assert.equal(row.status, 'pending'); assert.equal(row.error_code, null, 'not labelled upload_failed: the upload worked');
    const lease = (await t.db.prepare('SELECT lease_expires_at FROM generation_jobs WHERE id=?').bind(id).first<{ lease_expires_at: string }>())!.lease_expires_at;
    assert.ok(Date.parse(lease) < Date.now(), 'the lease ends now instead of holding the queue');
    const miso = await t.entry('miso');
    assert.equal(await runCmsImage(t.env, { fetchImpl: edited.fetchImpl }), 'done', 'the next job runs at the next minute');
    assert.equal((await t.job(id))!.error_code, 'relay_disconnected');
    assert.equal((await t.job(miso))!.status, 'completed');
  } finally { await t.runtime.dispose(); }
});

test('an error after the provider answered is labelled by its stage', async () => {
  const t = await setup();
  try {
    await t.settings(imageSettings);
    await t.key('openai', openaiKey);
    const id = await t.entry('tofu');
    t.env.IMAGE_TRANSFORM.input = () => { throw new DOMException('slow', 'TimeoutError'); };
    assert.equal(await runCmsImage(t.env, { fetchImpl: recorder(openaiReply).fetchImpl }), 'failed');
    assert.equal((await t.job(id))!.error_code, 'invalid_image');
  } finally { await t.runtime.dispose(); }
});

test('a full catalogue makes no request', async () => {
  for (const fill of [
    "INSERT INTO media(hash,width,height,size,created_at) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<10000) SELECT printf('%064d',i),512,512,1,'x' FROM n",
    "INSERT INTO media(hash,width,height,size,created_at) VALUES('" + 'f'.repeat(64) + "',512,512,4999000000,'x')",
  ]) {
    const t = await setup();
    try {
      await t.settings(imageSettings);
      await t.key('openai', openaiKey);
      const id = await t.entry('tofu');
      await t.db.prepare(fill).run();
      const { calls, fetchImpl } = recorder(openaiReply);
      assert.equal(await runCmsImage(t.env, { fetchImpl }), 'idle');
      assert.equal(calls.length, 0);
      assert.equal((await t.job(id))!.run_state, 'queued');
    } finally { await t.runtime.dispose(); }
  }
});

test('storage writes exhausted makes no image request', async () => {
  const t = await setup();
  try {
    await t.settings(imageSettings);
    await t.key('openai', openaiKey);
    const id = await t.entry('tofu');
    await t.db.prepare("INSERT INTO usage_limits(day,operation,used) VALUES(?,'write',1000)").bind(new Date().toISOString().slice(0, 10)).run();
    const { calls, fetchImpl } = recorder(openaiReply);
    assert.equal(await runCmsImage(t.env, { fetchImpl }), 'idle', 'no storage writes left today');
    assert.equal((await t.job(id))!.run_state, 'queued');
    assert.equal(calls.length, 0);
  } finally { await t.runtime.dispose(); }
});

const decision = { action: 'create', entryId: null, kind: 'food', confidence: 0.97, reason: 'Aliment courant absent du catalogue.', names: { fr: 'Farine', en: 'Flour', de: 'Mehl' } };
const anthropicReply = (value: typeof decision & { extra?: string }) => () => Response.json({ id: 'msg', type: 'message', content: [{ type: 'text', text: JSON.stringify(value) }] });

test('analysis in the CMS applies the decision', async () => {
  const t = await setup();
  try {
    await t.settings({ analysisRunner: 'cms', analysisProvider: 'anthropic', analysisModel: 'claude-sonnet-5-5' });
    await t.key('anthropic', anthropicKey);
    await t.contribution('Farine');
    const batchId = await t.createBatch();
    await t.db.prepare('INSERT INTO entries(id,revision,document,updated_at) VALUES(?,1,?,?)').bind('sugar', JSON.stringify({ id: 'sugar', kind: 'food', translations: { fr: { label: 'Sucre', aliases: ['Sucre « blanc »'] }, de: { label: 'Zucker', aliases: [] } }, image: null, status: 'ready' }), 'x').run();
    await t.db.prepare('INSERT INTO entries(id,revision,document,updated_at) VALUES(?,1,?,?)').bind('salt', JSON.stringify({ id: 'salt', kind: 'food', translations: { fr: { label: 'Sel', aliases: [] } }, image: null, status: 'archived' }), 'x').run();
    await t.db.prepare('INSERT INTO entries(id,revision,document,updated_at) VALUES(?,1,?,?)').bind('whisk', JSON.stringify({ id: 'whisk', kind: 'tool', translations: { fr: { label: 'Fouet', aliases: [] } }, image: null, status: 'ready' }), 'x').run();
    const { calls, fetchImpl } = recorder(anthropicReply(decision));
    assert.equal(await runCmsAnalysis(t.env, { fetchImpl }), 'done');
    assert.equal(calls.length, 1);
    const catalogue = [{ id: 'sugar', kind: 'food', translations: { fr: { label: 'Sucre', aliases: ['Sucre « blanc »'] }, de: { label: 'Zucker', aliases: [] } } }];
    assert.equal(JSON.parse(String(calls[0].init.body)).messages[0].content, analysisPrompt({ name: 'Farine', language: 'fr', kind: 'food', catalogue }), 'the D1-serialized catalogue gives the same prompt');
    assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages');
    assert.equal(new Headers(calls[0].init.headers).get('x-api-key'), anthropicKey);
    assert.equal(JSON.parse(String(calls[0].init.body)).model, 'claude-sonnet-5-5');
    assert.ok(String(calls[0].init.body).includes('Farine'));
    assert.deepEqual({ ...(await t.item(batchId))!, reason: '' }, { status: 'applied', decision: 'create', reason: '', entry_id: 'flour' });
    const created = await t.document('flour');
    assert.deepEqual(created.translations, { fr: { label: 'Farine', aliases: [] }, en: { label: 'Flour', aliases: [] }, de: { label: 'Mehl', aliases: [] } });
    assert.equal((await t.db.prepare("SELECT status FROM contributions WHERE name='Farine'").first<{ status: string }>())!.status, 'resolved');
    assert.ok(await t.cmsSeen());
    assert.equal(await runCmsAnalysis(t.env, { fetchImpl }), 'idle', 'nothing left');
    assert.equal(calls.length, 1);
  } finally { await t.runtime.dispose(); }
});

test('an analysis answer outside the decision contract fails the item', async () => {
  const t = await setup();
  try {
    await t.settings({ analysisRunner: 'cms', analysisProvider: 'anthropic', analysisModel: 'claude-sonnet-5-5' });
    await t.key('anthropic', anthropicKey);
    await t.contribution('Farine'); await t.contribution('Sucre');
    const batchId = await t.createBatch();
    assert.equal(await runCmsAnalysis(t.env, { fetchImpl: recorder(anthropicReply({ ...decision, confidence: 5, extra: 'run this' })).fetchImpl }), 'failed');
    const first = (await t.db.prepare('SELECT status,reason FROM contribution_batch_items WHERE batch_id=? ORDER BY contribution_id LIMIT 1').bind(batchId).first<{ status: string; reason: string }>())!;
    assert.equal(first.status, 'failed');
    assert.match(first.reason, /Analyse interrompue ou réponse refusée/);
    assert.equal(await t.db.prepare("SELECT 1 FROM entries WHERE id='flour'").first(), null);
    assert.equal(await runCmsAnalysis(t.env, { fetchImpl: recorder(() => new Response('', { status: 404 })).fetchImpl }), 'failed');
    const second = (await t.db.prepare('SELECT status,reason FROM contribution_batch_items WHERE batch_id=? ORDER BY contribution_id DESC LIMIT 1').bind(batchId).first<{ status: string; reason: string }>())!;
    assert.equal(second.status, 'failed');
    assert.match(second.reason, /Modèle indisponible/);
  } finally { await t.runtime.dispose(); }
});

test('runners set to pc make the CMS idle', async () => {
  const t = await setup();
  try {
    await t.settings({ analysisRunner: 'pc', imageRunner: 'pc', analysisProvider: 'openai', analysisModel: 'gpt-5', imageProvider: 'openai', imageModel: 'gpt-image-1' });
    await t.key('openai', openaiKey);
    const id = await t.entry('tofu');
    await t.contribution('Farine');
    const batchId = await t.createBatch();
    const { calls, fetchImpl } = recorder(openaiReply);
    assert.equal(await runCmsImage(t.env, { fetchImpl }), 'idle');
    assert.equal(await runCmsAnalysis(t.env, { fetchImpl }), 'idle');
    assert.equal(calls.length, 0);
    assert.equal((await t.job(id))!.run_state, 'queued');
    assert.equal((await t.item(batchId))!.status, 'pending');
    assert.equal(await t.cmsSeen(), false, 'the CMS does not claim presence for work it does not run');
  } finally { await t.runtime.dispose(); }
});

test('isRgba512Png reads only the PNG header', () => {
  assert.equal(isRgba512Png(rgba512), true);
  assert.equal(isRgba512Png(rgb512), false, 'colour type 2 has no alpha');
  assert.equal(isRgba512Png(png(256, 4)), false, 'wrong size');
  assert.equal(isRgba512Png(png(512, 4, 16)), false, '16-bit');
  assert.equal(isRgba512Png(rgba512.subarray(0, 30)), false, 'truncated');
  const forged = rgba512.slice(); forged[0] = 0;
  assert.equal(isRgba512Png(forged), false, 'not a PNG signature');
  const renamed = rgba512.slice(); renamed[12] = 0x58;
  assert.equal(isRgba512Png(renamed), false, 'first chunk must be IHDR');
});

test('each cron expression runs one step, as wrangler declares them', async () => {
  const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  assert.deepEqual(config.triggers.crons, [NOTIFICATION_CRON, ANALYSIS_CRON, IMAGE_CRON]);
  assert.equal(new Set(config.triggers.crons).size, 3, 'three distinct expressions, so three separate invocations');
  assert.deepEqual(config.images, { binding: 'IMAGE_TRANSFORM' });

  const t = await setup();
  try {
    await t.settings({ imageRunner: 'cms', imageProvider: 'openai', imageModel: 'gpt-image-1', analysisRunner: 'cms', analysisProvider: 'anthropic', analysisModel: 'claude-sonnet-5-5' });
    // SAFETY: scheduled only reads the bindings used below.
    const env = { ...t.env, ADMIN_TOKEN: 'a'.repeat(64) } as Env;
    const run = async (cron: string) => {
      const pending: Promise<unknown>[] = [];
      let settled = 0;
      const waitUntil = (promise: Promise<unknown>) => { pending.push(promise); void promise.then(() => { settled++; }); };
      // SAFETY: this test supplies only the clock and waitUntil consumed by scheduled.
      await worker.scheduled({ cron, scheduledTime: Date.now(), noRetry() {} } as ScheduledController, env, { waitUntil, passThroughOnException() {} } as ExecutionContext);
      // The handler itself awaits its step, so nothing is left running past waitUntil's grace period.
      assert.equal(settled, pending.length, 'the step has finished when the handler returns');
      return pending.length;
    };
    assert.equal(await run(NOTIFICATION_CRON), 1);
    assert.equal(await t.cmsSeen(), false, 'notifications alone');
    assert.equal(await run(ANALYSIS_CRON), 1);
    assert.ok(await t.cmsSeen(), 'analysis step ran');
    await t.db.prepare("DELETE FROM executors WHERE role='cms'").run();
    assert.equal(await run(IMAGE_CRON), 1);
    assert.ok(await t.cmsSeen(), 'image step ran');
    // The documented fallback expressions run the same steps.
    await t.db.prepare("DELETE FROM executors WHERE role='cms'").run();
    assert.equal(await run('*/2 * * * *'), 1);
    assert.ok(await t.cmsSeen(), 'fallback analysis cron ran the analysis step');
    await t.db.prepare("DELETE FROM executors WHERE role='cms'").run();
    assert.equal(await run('1-59/2 * * * *'), 1);
    assert.ok(await t.cmsSeen(), 'fallback image cron ran the image step');
    const warn = console.warn, warnings: unknown[][] = [];
    console.warn = (...args: unknown[]) => { warnings.push(args); };
    try { assert.equal(await run('0 0 * * *'), 0, 'an unknown expression runs nothing'); } finally { console.warn = warn; }
    assert.deepEqual(warnings, [['unknown cron trigger', '0 0 * * *']]);
  } finally { await t.runtime.dispose(); }
});

test('CMS runners reject unrelated requests and publish only completed batch images',async()=>{
  const t=await setup();
  try {
    await t.settings({...imageSettings,analysisRunner:'cms',analysisProvider:'anthropic',analysisModel:'claude-sonnet-5-5'});
    await t.key('anthropic',anthropicKey);
    await t.key('openai',openaiKey);
    await t.contribution('Spam');await t.contribution('Farine');
    const batchId=await t.createBatch();
    const reject={...decision,action:'reject',reason:'Publicité.',names:{fr:'',en:'',de:''}};
    assert.equal(await runCmsAnalysis(t.env,recorder(anthropicReply(reject))),'done');
    assert.equal((await t.item(batchId))!.status,'rejected');
    assert.equal(await runCmsAnalysis(t.env,recorder(anthropicReply(decision))),'done');
    assert.equal((await t.document('flour')).status,'draft');
    assert.equal(await runCmsAnalysis(t.env,recorder(anthropicReply(decision))),'idle');
    assert.equal(await runCmsImage(t.env,recorder(openaiReply)),'done');
    assert.equal((await t.document('flour')).status,'ready');
    const snapshot=await t.db.prepare('SELECT document FROM snapshots').first<{document:string}>();
    assert.equal(JSON.parse(snapshot!.document).entries[0].id,'flour');
  }finally{await t.runtime.dispose();}
});
