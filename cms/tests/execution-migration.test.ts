import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations, migrationFiles } from './migrations';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

test('migration 0014 keeps keys and relay presence', async () => {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default { fetch() { return new Response("test"); } }', d1Databases: ['DB'], compatibilityDate: '2026-10-29' }));
  try {
    const db = await runtime.getD1Database('DB');
    const files = migrationFiles();
    const before = files.filter(file => file < '0014');
    await applyMigrations(db, before);
    await db.prepare("INSERT INTO provider_keys(provider,api_key,updated_at) VALUES('openai','sk-test','2026-12-05T09:00:00Z')").run();
    await db.prepare("INSERT INTO generation_relay(id,last_seen) VALUES(1,'2026-12-05T10:00:00Z')").run();
    await db.prepare("INSERT INTO relay_capabilities(id,models,updated_at) VALUES(1,'[{\"id\":\"gpt-5\",\"label\":\"GPT-5\"}]','2026-12-05T10:00:00Z')").run();
    await db.prepare("INSERT INTO contribution_batches(id,status,model,effort,created_at) VALUES('b1','completed','gpt-5','low','2026-12-05T08:00:00Z')").run();
    await applyMigrations(db, files.filter(file => file >= '0014'));
    const key = await db.prepare("SELECT provider,api_key,updated_at FROM provider_keys").all();
    assert.deepEqual(key.results, [{ provider: 'openai', api_key: 'sk-test', updated_at: '2026-12-05T09:00:00Z' }]);
    await db.prepare("INSERT INTO provider_keys(provider,api_key,updated_at) VALUES('anthropic','k','2026-12-05T11:00:00Z')").run();
    await assert.rejects(db.prepare("INSERT INTO provider_keys(provider,api_key,updated_at) VALUES('mistral','k','2026-12-05T11:00:00Z')").run());
    const executors = await db.prepare('SELECT role,last_seen,models,protocol FROM executors').all();
    assert.deepEqual(executors.results, [{ role: 'pc', last_seen: '2026-12-05T10:00:00Z', models: '[{"id":"gpt-5","label":"GPT-5"}]', protocol: 1 }]);
    const batch = await db.prepare("SELECT runner,provider FROM contribution_batches WHERE id='b1'").first();
    assert.deepEqual(batch, { runner: 'pc', provider: '' });
    await assert.rejects(db.prepare("INSERT INTO executors(role,last_seen) VALUES('laptop','x')").run());
    const old = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('generation_relay','relay_capabilities')").all();
    assert.deepEqual(old.results, []);
    assert.ok((await db.prepare("SELECT 1 FROM pragma_table_info('generation_jobs') WHERE name='runner'").first()), 'image jobs record their runner');
    await db.prepare("INSERT INTO entries(id,revision,document,updated_at) VALUES('tofu',1,'{}','2026-12-05T11:00:00Z')").run();
    const job = (id: string, runner: string | null) => db.prepare("INSERT INTO generation_jobs(id,entry_id,entry_revision,prompt,created_at,status,runner) VALUES(?,'tofu',1,'p','2026-12-05T11:00:00Z','completed',?)").bind(id, runner).run();
    await job('j-null', null); await job('j-cms', 'cms'); await job('j-server', 'server'); await job('j-pc', 'pc');
    await assert.rejects(job('j-laptop', 'laptop'), 'only a known place can hold an image job');
  } finally { await runtime.dispose(); }
});

const migrateFrom = async (seed: (db: D1Database) => Promise<void>) => {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default { fetch() { return new Response("test"); } }', d1Databases: ['DB'], compatibilityDate: '2026-10-29' }));
  const db = await runtime.getD1Database('DB');
  const files = migrationFiles();
  await applyMigrations(db, files.filter(file => file < '0014'));
  await seed(db);
  await applyMigrations(db, files.filter(file => file >= '0014'));
  return { runtime, db };
};

test('migration 0014 without a relay row creates no executor', async () => {
  const { runtime, db } = await migrateFrom(async () => {});
  try {
    assert.deepEqual((await db.prepare('SELECT role FROM executors').all()).results, []);
  } finally { await runtime.dispose(); }
});

test('migration 0014 with a relay but no capabilities keeps an empty model list', async () => {
  const { runtime, db } = await migrateFrom(async db => { await db.prepare("INSERT INTO generation_relay(id,last_seen) VALUES(1,'2026-12-05T10:00:00Z')").run(); });
  try {
    assert.deepEqual((await db.prepare('SELECT role,last_seen,models FROM executors').all()).results, [{ role: 'pc', last_seen: '2026-12-05T10:00:00Z', models: '[]' }]);
  } finally { await runtime.dispose(); }
});
