import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations, migrationFiles } from './migrations';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { generationRoutes, getSettings, defaultSettings } from '../src/generation';

async function setup() {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default { fetch() { return new Response("test"); } }', d1Databases: ['DB'], compatibilityDate: '2026-10-29' }));
  const db = await runtime.getD1Database('DB');
  await applyMigrations(db, migrationFiles());
  const call = async (localExecutor: boolean, method: string, value?: ReturnType<typeof put>) => (await generationRoutes(new Request('http://local/api/admin/settings', { method, body: value === undefined ? undefined : JSON.stringify(value) }), db, 'admin', { localExecutor }))!;
  return { runtime, db, call };
}
const put = (settings: Record<string, string | boolean | number>, revision = 0) => ({ revision, settings });

test('old settings document resolves to pc and derived provider', async () => {
  const t = await setup();
  try {
    const { style, acceptContributions } = defaultSettings;
    const old = { style, dailyRequests: 5, acceptContributions, automaticGeneration: true, analysisModel: 'claude-sonnet-5-5', analysisEffort: 'medium', dailyAnalyses: 100, imageProvider: 'codex', imageModel: '' };
    await t.db.prepare('INSERT INTO settings(id,revision,document) VALUES(1,1,?)').bind(JSON.stringify(old)).run();
    const { settings } = await getSettings(t.db);
    assert.equal(settings.analysisRunner, 'pc');
    assert.equal(settings.imageRunner, 'pc');
    assert.equal(settings.analysisProvider, 'claude');
    assert.equal(defaultSettings.analysisProvider, 'codex');
    assert.ok(!('dailyRequests' in settings) && !('dailyAnalyses' in settings), 'former daily limits are dropped');
  } finally { await t.runtime.dispose(); }
});

test('settings PUT rejects combinations outside the matrix', async () => {
  const t = await setup();
  try {
    const s = defaultSettings;
    for (const bad of [
      { imageRunner: 'cms', imageProvider: 'codex' },
      { imageRunner: 'cms', imageProvider: 'grok' },
      { imageRunner: 'cms', imageProvider: 'gemini', imageModel: 'm' },
      { analysisRunner: 'cms', analysisProvider: 'codex' },
      { analysisRunner: 'server' },
      { imageRunner: 'server' },
    ]) assert.equal((await t.call(false, 'PUT', put({ ...s, ...bad }))).status, 400, JSON.stringify(bad));
    assert.equal((await t.call(false, 'PUT', put({ ...s, analysisRunner: 'cms', analysisProvider: 'anthropic', analysisModel: 'claude-sonnet-5-5' }))).status, 200);
  } finally { await t.runtime.dispose(); }
});

test('Grok Build draws images on a PC or the server without a key or model', async () => {
  const t = await setup();
  try {
    const s = defaultSettings;
    assert.equal((await t.call(false, 'PUT', put({ ...s, imageRunner: 'pc', imageProvider: 'grok', imageModel: '' }))).status, 200);
    assert.equal((await t.call(true, 'PUT', put({ ...s, imageRunner: 'server', imageProvider: 'grok', imageModel: '' }, 1))).status, 200);
  } finally { await t.runtime.dispose(); }
});

test('server runner only on a local-executor host', async () => {
  const t = await setup();
  try {
    const s = defaultSettings;
    assert.equal((await t.call(true, 'PUT', put({ ...s, analysisRunner: 'server' }))).status, 200);
    assert.equal((await t.call(true, 'PUT', put({ ...s, analysisRunner: 'cms', analysisProvider: 'openai', analysisModel: 'gpt-5' }, 1))).status, 400);
    assert.deepEqual((await (await t.call(true, 'GET')).json<{ availableRunners: string[] }>()).availableRunners, ['server', 'pc']);
    assert.deepEqual((await (await t.call(false, 'GET')).json<{ availableRunners: string[] }>()).availableRunners, ['cms', 'pc']);
  } finally { await t.runtime.dispose(); }
});

test('model check uses the matching source', async () => {
  const t = await setup();
  try {
    const s = { ...defaultSettings, analysisProvider: 'codex' as const, analysisModel: 'gpt-5' };
    assert.equal((await t.call(false, 'PUT', put(s))).status, 400, 'unknown to the pc executor');
    await t.db.prepare("INSERT INTO executors(role,last_seen,models) VALUES('pc','2026-12-05T10:00:00Z','[{\"id\":\"gpt-5\",\"label\":\"GPT-5\"}]')").run();
    assert.equal((await t.call(true, 'PUT', put({ ...s, analysisRunner: 'server' }))).status, 400, 'server executor has no such model');
    assert.equal((await t.call(false, 'PUT', put({ ...s, analysisRunner: 'pc' }))).status, 200);
    assert.equal((await t.call(false, 'PUT', put({ ...s, analysisProvider: 'gemini', analysisModel: 'gemini-x' }, 1))).status, 200, 'API engine skips executors');
    assert.equal((await t.call(false, 'PUT', put({ ...s, analysisProvider: 'gemini', analysisModel: '' }, 2))).status, 400, 'API engine needs a model');
  } finally { await t.runtime.dispose(); }
});
