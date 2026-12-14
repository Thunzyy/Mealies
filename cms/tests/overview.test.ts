import test from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { applyMigrations } from './migrations';
import { buildOverview, readOverview } from '../src/overview';
import type { CatalogueEntry } from '../../shared/catalogue-contract/contract';

const now = new Date('2026-12-05T10:00:00Z');
const image = { hash: 'a'.repeat(64), provenance: 'ai', source: 'fixture', license: 'test' } as const;
const make = (id: string, status: CatalogueEntry['status'], withImage = true): CatalogueEntry => ({
  id, kind: 'food', status, image: withImage ? image : null, translations: { en: { label: id, aliases: [] } },
});
const base: Parameters<typeof buildOverview>[0] = {
  entries: [], published: null, contributions: [], pendingPhotos: 0, generationsToday: 0, analysesToday: 0,
  settings: { automaticGeneration: false, analysisRunner: 'pc', imageRunner: 'pc', analysisProvider: 'codex', imageProvider: 'codex' },
  executorSeen: {}, apiKeys: {}, mail: { enabled: false, lastSentAt: null, lastErrorAt: null }, now,
};

test('empty catalogue', () => {
  const overview = buildOverview(base);
  assert.deepEqual(overview.todo, { pendingContributions: 0, photosToReview: 0, entriesWithoutImage: 0, unpublishedChanges: false, mailFailing: false });
  assert.deepEqual(overview.execution.image, { runner: 'pc', state: 'offline', lastSeen: null, automatic: false });
  assert.equal(overview.catalogue.published + overview.catalogue.drafts + overview.catalogue.withoutImage + overview.catalogue.resolved30d, 0);
  assert.ok(!('generationLimit' in overview.catalogue) && !('analysisLimit' in overview.catalogue));
  assert.equal(overview.activity.length, 30);
  assert.ok(overview.activity.every(day => day.received === 0));
  assert.equal(overview.activity.at(-1)?.day, '2026-12-05');
  assert.equal(overview.activity[0].day, '2026-11-06');
});

test('counts by status and missing image', () => {
  const entries = [make('item-a', 'ready'), make('item-b', 'draft', false), make('item-c', 'draft')];
  const overview = buildOverview({ ...base, entries, published: [make('item-a', 'ready')], pendingPhotos: 2,
    contributions: [{ status: 'pending', created_at: '2026-12-05T01:00:00Z', resolved_at: null }, { status: 'pending', created_at: '2026-12-04T01:00:00Z', resolved_at: null }] });
  assert.deepEqual([overview.catalogue.published, overview.catalogue.drafts, overview.catalogue.withoutImage], [1, 2, 1]);
  assert.equal(overview.todo.entriesWithoutImage, 1);
  assert.equal(overview.todo.pendingContributions, 2);
  assert.equal(overview.todo.photosToReview, 2);
  assert.equal(overview.todo.unpublishedChanges, false);
  assert.equal(buildOverview({ ...base, entries, published: [] }).todo.unpublishedChanges, true);
});

test('pending contribution with a photo counts once', () => {
  const overview = buildOverview({ ...base, pendingPhotos: 1, contributions: [
    { status: 'pending', created_at: '2026-12-05T01:00:00Z', resolved_at: null, pendingPhoto: true },
    { status: 'pending', created_at: '2026-12-05T02:00:00Z', resolved_at: null },
  ] });
  assert.equal(overview.todo.pendingContributions, 1);
  assert.equal(overview.todo.photosToReview, 1);
});

test('pc runner keeps the 75 s rule', () => {
  const on = { ...base.settings, automaticGeneration: true };
  const image = (seen: string | null, settings = on) => buildOverview({ ...base, settings, executorSeen: { pc: seen } }).execution.image;
  assert.deepEqual(image(null), { runner: 'pc', state: 'offline', lastSeen: null, automatic: true });
  assert.equal(image('2026-12-05T09:58:45Z').state, 'offline');
  assert.equal(image('2026-12-05T09:58:46Z').state, 'online');
  assert.deepEqual(image('2026-12-05T09:59:30Z', base.settings), { runner: 'pc', state: 'online', lastSeen: '2026-12-05T09:59:30Z', automatic: false });
  assert.equal(image('not a date').state, 'offline');
});

test('cms runner with key and recent cron is online', () => {
  const settings = { ...base.settings, analysisRunner: 'cms' as const, analysisProvider: 'openai' as const };
  const status = (seen: string | null) => buildOverview({ ...base, settings, apiKeys: { openai: true }, executorSeen: { cms: seen } }).execution.analysis;
  assert.equal(status('2026-12-05T09:57:01Z').state, 'online');
  assert.equal(status('2026-12-05T09:56:59Z').state, 'offline');
  assert.equal(status(null).state, 'offline');
});

test('cms runner without key is missingKey', () => {
  const settings = { ...base.settings, imageRunner: 'cms' as const, imageProvider: 'openai' as const };
  const status = buildOverview({ ...base, settings, apiKeys: { openai: false }, executorSeen: { cms: '2026-12-05T09:59:59Z' } }).execution.image;
  assert.equal(status.state, 'missingKey');
  assert.equal(status.runner, 'cms');
});

test('different runners give two statuses', () => {
  const settings = { ...base.settings, analysisRunner: 'cms' as const, analysisProvider: 'anthropic' as const };
  const { execution } = buildOverview({ ...base, settings, apiKeys: { anthropic: true }, executorSeen: { cms: '2026-12-05T09:59:00Z', pc: '2026-12-05T09:59:50Z' } });
  assert.deepEqual([execution.analysis.runner, execution.analysis.state, execution.image.runner, execution.image.state], ['cms', 'online', 'pc', 'online']);
});

test('stale mail failure ignored', () => {
  const mail = (enabled: boolean, lastSentAt: string | null, lastErrorAt: string | null) => buildOverview({ ...base, mail: { enabled, lastSentAt, lastErrorAt } }).todo.mailFailing;
  assert.equal(mail(true, '2026-12-05T09:00:00Z', '2026-12-04T09:00:00Z'), false);
  assert.equal(mail(true, '2026-12-04T09:00:00Z', '2026-12-05T09:00:00Z'), true);
  assert.equal(mail(true, null, '2026-12-05T09:00:00Z'), true);
  assert.equal(mail(false, null, '2026-12-05T09:00:00Z'), false);
  assert.equal(mail(true, null, null), false);
});

test('activity buckets', () => {
  const overview = buildOverview({ ...base, contributions: [
    { status: 'resolved', created_at: '2026-12-03T00:00:00Z', resolved_at: '2026-12-04T00:00:00Z' },
    { status: 'pending', created_at: '2026-12-03T23:59:59Z', resolved_at: null },
    { status: 'resolved', created_at: '2026-11-04T10:00:00Z', resolved_at: '2026-11-04T12:00:00Z' },
  ] });
  assert.equal(overview.activity.find(day => day.day === '2026-12-03')?.received, 2);
  assert.equal(overview.activity.reduce((sum, day) => sum + day.received, 0), 2);
  assert.equal(overview.catalogue.resolved30d, 1);
});

test('readOverview reads migrated D1', async () => {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default { fetch() { return new Response("test"); } }', d1Databases: ['DB'], compatibilityDate: '2026-10-29' }));
  try {
    const db = await runtime.getD1Database('DB');
    await applyMigrations(db);
    const empty = await readOverview({ DB: db }, now);
    assert.equal(empty.todo.pendingContributions, 0);
    assert.equal(empty.catalogue.generationsToday, 0);
    await db.prepare("INSERT INTO contributions(name,normalized_name,language,kind,status,created_at) VALUES('Kiwi','kiwi','en','food','pending','2026-12-05T08:00:00Z')").run();
    await db.prepare("INSERT INTO contribution_analysis_runs(id,started_at,model) VALUES('r1','2026-12-05T08:00:00Z','m')").run();
    await db.prepare("INSERT INTO executors(role,last_seen) VALUES('pc','2026-12-05T09:59:50Z')").run();
    await db.prepare("INSERT INTO executors(role,last_seen) VALUES('cms','2020-01-01T00:00:00Z')").run();
    await db.prepare("INSERT INTO contributions(name,normalized_name,language,kind,status,created_at) VALUES('Fig','fig','en','food','pending','2026-12-05T08:30:00Z')").run();
    const figId = (await db.prepare("SELECT id FROM contributions WHERE normalized_name='fig'").first<{ id: number }>())!.id;
    await db.prepare("INSERT INTO contribution_photos(contribution_id,hash,object_key,size,width,height,status,created_at) VALUES(?,?,?,1,1,1,'pending','2026-12-05T08:30:00Z')").bind(figId, 'h', 'k').run();
    const result = await readOverview({ DB: db }, now);
    assert.equal(result.todo.pendingContributions, 1);
    assert.equal(result.todo.photosToReview, 1);
    assert.equal(result.catalogue.analysesToday, 1);
    assert.equal(result.activity.at(-1)?.received, 2);
    assert.deepEqual(result.execution.image, { runner: 'pc', state: 'online', lastSeen: '2026-12-05T09:59:50Z', automatic: true });
    assert.equal(result.execution.analysis.runner, 'pc');
  } finally { await runtime.dispose(); }
});
