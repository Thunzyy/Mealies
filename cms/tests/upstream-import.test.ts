import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations } from './migrations';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { PNG } from 'pngjs';
import worker, { type Env } from '../src/worker';
import { sha256 } from '../src/images';
import { IMPORT_BATCH, importBatch, selectMissing, UpstreamUnavailableError } from '../src/upstream-import';
import { entrySchema, type CatalogueEntry } from '../../shared/catalogue-contract/contract';

const ORIGIN = 'https://bank.example';
const H = (c: string) => c.repeat(64);
const entry = (id: string, label: string, hash: string | null, aliases: string[] = [], status: CatalogueEntry['status'] = 'ready'): CatalogueEntry => ({
  id, kind: 'tool', status, image: hash ? { hash, provenance: 'ai', source: 'fixture', license: 'test' } : null,
  translations: { en: { label, aliases } },
});
function png(color = 1, rgb = false) {
  const image = new PNG({ width: 32, height: 32 }); image.data.fill(255); image.data[0] = color;
  return PNG.sync.write(image, { colorType: rgb ? 2 : 6 });
}
async function setup() {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default{fetch(){return new Response("fixture")}}', compatibilityDate: '2026-10-29', d1Databases: ['DB'], r2Buckets: ['IMAGES'] }));
  const bindings = await runtime.getBindings<Env>();
  await applyMigrations(bindings.DB);
  return { runtime, bindings };
}
/** Fake public bank: media keyed by upstream hash; a number value is an HTTP status. */
function bank(entries: CatalogueEntry[], media: Record<string, Buffer | { status: number }>, layout: 'cms' | 'bucket' = 'cms', redirects = false) {
  const calls: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input); calls.push(url);
    assert.equal(new Headers(init?.headers).get('X-Mealie-Import'), '1');
    // Like workerd: Workers refuse redirect 'error' outright, so a redirect must come back unfollowed.
    if (init?.redirect === 'error') throw new TypeError('Invalid redirect value, must be one of "follow" or "manual"');
    assert.equal(init?.redirect, 'manual');
    if (redirects) return new Response(null, { status: 302, headers: { Location: 'https://elsewhere.example/catalogue.json' } });
    const manifest = () => Response.json({ schemaVersion: 1, revision: 3, publishedAt: '2026-12-04T00:00:00.000Z', entries });
    // A CMS answers its SPA page for unknown paths; a bucket has no importable route.
    if (url === `${ORIGIN}/catalogue.json`) return layout === 'bucket' ? manifest() : new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } });
    if (url === `${ORIGIN}/api/catalogue?importable=1`) return layout === 'cms' ? manifest() : new Response(null, { status: 404 });
    const hash = url.replace(`${ORIGIN}/media/`, '').replace('.png', '');
    const item = media[hash];
    if (item === undefined) return new Response(null, { status: 404 });
    if ('status' in item) return new Response(null, { status: item.status });
    return new Response(new Uint8Array(item), { headers: { 'Content-Type': 'image/png' } });
  };
  return { fetcher, calls };
}
const local = async (db: D1Database) => (await db.prepare('SELECT id,document FROM entries ORDER BY id').all<{ id: string; document: string }>()).results.map(r => entrySchema.parse(JSON.parse(r.document)));

test('selectMissing skips present ids and conflicting names, pages by id', () => {
  const loc = [entry('whisk', 'Whisk', H('a')), entry('old-ladle', 'Louche', null, [], 'archived')];
  const up = [entry('whisk', 'Whisk', H('a')), entry('ladle', 'Ladle', H('b'), ['louche']), entry('apple', 'Apple', H('c'))];
  assert.deepEqual(selectMissing(up, loc, null, 10), { batch: [up[2]], present: 1, conflicts: ['ladle'], next: null });
  const one = selectMissing(up, loc, null, 1);
  assert.deepEqual(one.batch.map(e => e.id), ['apple']);
  assert.equal(one.next, 'apple');
  assert.deepEqual(selectMissing(up, loc, 'apple', 10).batch, []);
});

test('a bank that redirects is never followed and reads as unavailable', async () => {
  const { runtime, bindings } = await setup();
  try {
    const { fetcher, calls } = bank([entry('apple', 'Apple', H('c'))], { [H('c')]: png() }, 'bucket', true);
    await assert.rejects(importBatch(bindings, ORIGIN, null, fetcher), UpstreamUnavailableError);
    assert.ok(calls.every(url => url.startsWith(ORIGIN)), 'no request leaves the chosen origin');
    assert.deepEqual(await local(bindings.DB), []);
  } finally { await runtime.dispose(); }
});

test('imports missing entries with their image into D1 and R2', async () => {
  const { runtime, bindings } = await setup();
  try {
    const bytes = png(); const { fetcher } = bank([entry('apple', 'Apple', H('c'))], { [H('c')]: bytes });
    const report = await importBatch(bindings, ORIGIN, null, fetcher);
    assert.deepEqual(report, { imported: ['apple'], present: 0, skipped: [], next: null, stopped: null });
    const [saved] = await local(bindings.DB);
    assert.equal(saved.status, 'ready');
    const hash = saved.image!.hash; assert.equal(hash, await sha256(bytes));
    assert.ok(await bindings.IMAGES.get(`${hash}.png`));
    assert.equal((await bindings.DB.prepare('SELECT uploaded FROM media WHERE hash=?').bind(hash).first<{ uploaded: number }>())?.uploaded, 1);
  } finally { await runtime.dispose(); }
});

test('rerun counts imported entries as present', async () => {
  const { runtime, bindings } = await setup();
  try {
    const { fetcher } = bank([entry('apple', 'Apple', H('c'))], { [H('c')]: png() });
    await importBatch(bindings, ORIGIN, null, fetcher);
    const again = await importBatch(bindings, ORIGIN, null, fetcher);
    assert.deepEqual(again, { imported: [], present: 1, skipped: [], next: null, stopped: null });
    assert.equal((await local(bindings.DB)).length, 1);
  } finally { await runtime.dispose(); }
});

test('archived local entry blocks import', async () => {
  const { runtime, bindings } = await setup();
  try {
    const archived = entry('old-ladle', 'Louche', null, [], 'archived');
    await bindings.DB.prepare('INSERT INTO entries(id,revision,document,updated_at) VALUES(?,1,?,?)').bind(archived.id, JSON.stringify(archived), 'now').run();
    const { fetcher } = bank([entry('ladle', 'Ladle', H('b'), ['louche'])], { [H('b')]: png() });
    const report = await importBatch(bindings, ORIGIN, null, fetcher);
    assert.deepEqual(report.skipped, [{ id: 'ladle', reason: 'conflict' }]);
    assert.deepEqual(report.imported, []);
    assert.deepEqual((await local(bindings.DB)).map(e => e.id), ['old-ladle']);
  } finally { await runtime.dispose(); }
});

test('invalid upstream image is skipped and the batch continues', async () => {
  const { runtime, bindings } = await setup();
  try {
    const { fetcher } = bank([entry('apple', 'Apple', H('c')), entry('bowl', 'Bowl', H('d'))], { [H('c')]: png(1, true), [H('d')]: png(2) });
    const report = await importBatch(bindings, ORIGIN, null, fetcher);
    assert.deepEqual(report.skipped, [{ id: 'apple', reason: 'invalid-image' }]);
    assert.deepEqual(report.imported, ['bowl']);
  } finally { await runtime.dispose(); }
});

test('rate limit stops and resumes at the failed entry', async () => {
  const { runtime, bindings } = await setup();
  try {
    const entries = [entry('apple', 'Apple', H('c')), entry('bowl', 'Bowl', H('d'))];
    const media = { [H('c')]: png(1), [H('d')]: { status: 429 } };
    const first = await importBatch(bindings, ORIGIN, null, bank(entries, media).fetcher);
    assert.deepEqual(first, { imported: ['apple'], present: 0, skipped: [], next: 'apple', stopped: 'rate-limited' });
    media[H('d')] = png(2);
    const second = await importBatch(bindings, ORIGIN, first.next, bank(entries, media).fetcher);
    assert.deepEqual(second.imported, ['bowl']); assert.equal(second.stopped, null);
    // First walked entry failing keeps the incoming cursor.
    const third = await importBatch(bindings, ORIGIN, 'zzz', bank([entry('zzzz', 'Zed', H('e'))], { [H('e')]: { status: 429 } }).fetcher);
    assert.deepEqual([third.next, third.stopped], ['zzz', 'rate-limited']);
  } finally { await runtime.dispose(); }
});

test('entries without an image are skipped, never saved ready', async () => {
  const { runtime, bindings } = await setup();
  try {
    const report = await importBatch(bindings, ORIGIN, null, bank([entry('bare', 'Bare', null)], {}).fetcher);
    assert.deepEqual(report.skipped, [{ id: 'bare', reason: 'invalid-image' }]);
    assert.deepEqual(await local(bindings.DB), []);
  } finally { await runtime.dispose(); }
});

test('stopped run counts only entries walked before the failed one', async () => {
  const { runtime, bindings } = await setup();
  try {
    const loc = entry('a-present', 'Present', null);
    await bindings.DB.prepare('INSERT INTO entries(id,revision,document,updated_at) VALUES(?,1,?,?)').bind(loc.id, JSON.stringify(loc), 'now').run();
    const entries = [entry('a-present', 'Present', null), entry('b-dup', 'Present', H('b')), entry('c-ok', 'Ok', H('c')), entry('d-fail', 'Fail', H('d')),
      entry('e-present', 'Present', null), entry('f-dup', 'Present', H('f'))];
    const media = { [H('c')]: png(1), [H('d')]: { status: 429 } };
    const first = await importBatch(bindings, ORIGIN, null, bank(entries, media).fetcher);
    assert.deepEqual(first, { imported: ['c-ok'], present: 1, skipped: [{ id: 'b-dup', reason: 'conflict' }], next: 'c-ok', stopped: 'rate-limited' });
    media[H('d')] = png(2);
    const second = await importBatch(bindings, ORIGIN, first.next, bank(entries, media).fetcher);
    assert.equal(second.present, 0);
    assert.deepEqual(second.imported, ['d-fail']);
    assert.deepEqual(second.skipped, [{ id: 'e-present', reason: 'conflict' }, { id: 'f-dup', reason: 'conflict' }]);
    // Totals of both runs equal one uninterrupted run over the same data.
    assert.equal(first.present + second.present, 1);
    assert.equal(first.skipped.length + second.skipped.length, 3);
  } finally { await runtime.dispose(); }
});

test('oversized media is skipped without trusting Content-Length', async () => {
  const { runtime, bindings } = await setup();
  try {
    const { fetcher } = bank([entry('apple', 'Apple', H('c'))], { [H('c')]: Buffer.alloc(4 * 1024 * 1024 + 1) });
    assert.deepEqual((await importBatch(bindings, ORIGIN, null, fetcher)).skipped, [{ id: 'apple', reason: 'invalid-image' }]);
  } finally { await runtime.dispose(); }
});

test('route refuses non-https origins and non-admin callers', async () => {
  const { runtime, bindings } = await setup();
  try {
    const env = { ...bindings, ADMIN_TOKEN: 'a'.repeat(64), AUTOMATION_TOKEN: 'b'.repeat(64), CONTRIBUTION_LIMIT: { limit: async () => ({ success: true }) }, AUTH_LIMIT: { limit: async () => ({ success: true }) }, IMPORT_LIMIT: { limit: async () => ({ success: true }) } };
    const call = (token: string, origin: string) => worker.fetch(new Request('https://local.test/api/admin/upstream-import', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ origin, after: null }) }), env);
    assert.equal((await call('a'.repeat(64), 'http://bank.example')).status, 400);
    assert.equal((await call('b'.repeat(64), ORIGIN)).status, 403);
  } finally { await runtime.dispose(); }
});

test('an import through the route publishes the new entries, like a save', async () => {
  const { runtime, bindings } = await setup();
  const real = globalThis.fetch;
  try {
    const env = { ...bindings, ADMIN_TOKEN: 'a'.repeat(64), CONTRIBUTION_LIMIT: { limit: async () => ({ success: true }) }, AUTH_LIMIT: { limit: async () => ({ success: true }) }, IMPORT_LIMIT: { limit: async () => ({ success: true }) } };
    globalThis.fetch = bank([entry('apple', 'Apple', H('c'))], { [H('c')]: png() }, 'bucket').fetcher;
    const imported = await worker.fetch(new Request('https://local.test/api/admin/upstream-import', { method: 'POST', headers: { Authorization: 'Bearer ' + 'a'.repeat(64), 'Content-Type': 'application/json' }, body: JSON.stringify({ origin: ORIGIN, after: null }) }), env);
    assert.equal(imported.status, 200);
    globalThis.fetch = real;
    const catalogue = await (await worker.fetch(new Request('https://local.test/api/catalogue'), env)).json<{ entries: CatalogueEntry[] }>();
    assert.deepEqual(catalogue.entries.map(item => item.id), ['apple'], 'the app sees the imported entry');
    const image = catalogue.entries[0].image!;
    assert.equal((await worker.fetch(new Request(`https://local.test/media/${image.hash}.png`), env)).status, 200, 'its image is public');
  } finally { globalThis.fetch = real; await runtime.dispose(); }
});

test('only import-tagged media requests count against the import limit, keyed by the calling Worker', async () => {
  const { runtime, bindings } = await setup();
  try {
    const keys: string[] = []; let success = true;
    const env = { ...bindings, ADMIN_TOKEN: 'a'.repeat(64), CONTRIBUTION_LIMIT: { limit: async () => ({ success: true }) }, AUTH_LIMIT: { limit: async () => ({ success: true }) }, IMPORT_LIMIT: { limit: async ({ key }: { key: string }) => { keys.push(key); return { success }; } } };
    const get = (path: string) => worker.fetch(new Request('https://local.test' + path, { headers: { 'X-Mealie-Import': '1', 'CF-Worker': 'importer.example', 'CF-Connecting-IP': '203.0.113.7' } }), env);
    assert.equal((await get('/api/catalogue?importable=1')).status, 200);
    assert.deepEqual(keys, [], 'the importable manifest is not throttled');
    assert.equal((await get(`/media/${H('c')}.png`)).status, 401, 'unknown media stays private');
    assert.deepEqual(keys, ['importer.example']);
    success = false;
    assert.equal((await get(`/media/${H('c')}.png`)).status, 429);
    assert.equal((await get('/api/catalogue?importable=1')).status, 200);
  } finally { await runtime.dispose(); }
});

test('a rate-limited manifest stops the run without importing or failing', async () => {
  const { runtime, bindings } = await setup();
  try {
    const fetcher: typeof fetch = async () => new Response(null, { status: 429 });
    assert.deepEqual(await importBatch(bindings, ORIGIN, 'apple', fetcher), { imported: [], present: 0, skipped: [], next: 'apple', stopped: 'rate-limited' });
    assert.deepEqual(await importBatch(bindings, ORIGIN, null, fetcher), { imported: [], present: 0, skipped: [], next: null, stopped: 'rate-limited' });
    assert.deepEqual(await local(bindings.DB), []);
  } finally { await runtime.dispose(); }
});

test('a batch fetches at most five images', async () => {
  const { runtime, bindings } = await setup();
  try {
    assert.equal(IMPORT_BATCH, 5);
    const entries = 'abcdef0'.split('').map(letter => entry(`item-${letter}`, `Item ${letter}`, H(letter)));
    const media = Object.fromEntries(entries.map((item, index) => [item.image!.hash, png(index + 1)]));
    const { fetcher, calls } = bank(entries, media);
    const report = await importBatch(bindings, ORIGIN, null, fetcher);
    assert.equal(calls.filter(url => url.includes('/media/')).length, 5);
    assert.deepEqual([report.imported.length, report.next], [5, 'item-d']);
  } finally { await runtime.dispose(); }
});

test('an oversized manifest is refused without trusting Content-Length', async () => {
  const { runtime, bindings } = await setup();
  try {
    // Valid JSON padded with whitespace: only the size makes it unacceptable.
    const huge = JSON.stringify({ schemaVersion: 1, revision: 1, publishedAt: '2026-12-04T00:00:00.000Z', entries: [] }) + ' '.repeat(8_000_001);
    const fetcher: typeof fetch = async () => new Response(huge, { headers: { 'Content-Type': 'application/json' } });
    await assert.rejects(importBatch(bindings, ORIGIN, null, fetcher), UpstreamUnavailableError);
  } finally { await runtime.dispose(); }
});

test('imports from a public bank bucket and from a CMS origin alike', async () => {
  for (const layout of ['bucket', 'cms'] as const) {
    const { runtime, bindings } = await setup();
    try {
      const { fetcher, calls } = bank([entry('apple', 'Apple', H('c'))], { [H('c')]: png() }, layout);
      const report = await importBatch(bindings, ORIGIN, null, fetcher);
      assert.deepEqual(report.imported, ['apple'], layout);
      assert.equal(calls.includes(`${ORIGIN}/api/catalogue?importable=1`), layout === 'cms', layout);
    } finally { await runtime.dispose(); }
  }
});
