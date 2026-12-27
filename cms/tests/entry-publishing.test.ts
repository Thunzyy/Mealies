import test from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { PNG } from 'pngjs';
import { z } from 'zod';
import worker, { type Env } from '../src/worker';
import { completeImageJob, defaultSettings } from '../src/generation';
import { MEDIA_GRACE_MS, pruneUnusedMedia } from '../src/media-store';
import { applyMigrations, migrationFiles } from './migrations';
import { entrySchema, manifestSchema, type CatalogueEntry } from '../../shared/catalogue-contract/contract';

async function setup(files?: string[]) {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default{fetch(){return new Response("fixture")}}', compatibilityDate: '2026-10-29', d1Databases: ['DB'], r2Buckets: ['IMAGES'] }));
  const bindings = await runtime.getBindings<Env>(), db = bindings.DB;
  await applyMigrations(db, files);
  const allow = { limit: async () => ({ success: true }) };
  const env = { ...bindings, ADMIN_TOKEN: 'a'.repeat(64), AUTOMATION_TOKEN: 'b'.repeat(64), CONTRIBUTION_LIMIT: allow, AUTH_LIMIT: allow, IMPORT_LIMIT: allow };
  const call = (path: string, method = 'GET', payload?: string | Uint8Array<ArrayBuffer>) => {
    const headers = new Headers({ Authorization: 'Bearer ' + 'a'.repeat(64) });
    if (payload) headers.set('Content-Type', payload instanceof Uint8Array ? 'image/png' : 'application/json');
    if (payload instanceof Uint8Array) headers.set('Content-Length', String(payload.length));
    const options = method === 'GET' || method === 'HEAD' ? { method, headers } : { method, headers, body: payload };
    return worker.fetch(new Request('https://local.test' + path, options), env);
  };
  let color = 0;
  const upload = async () => {
    const image = new PNG({ width: 32, height: 32 }); image.data.fill(0);
    image.data[32 * 16 * 4 + 64] = ++color; image.data[32 * 16 * 4 + 67] = 255;
    const result = await call('/api/admin/images', 'POST', new Uint8Array(PNG.sync.write(image)));
    assert.equal(result.status, 201, await result.clone().text());
    return z.object({ hash: z.string() }).parse(await result.json()).hash;
  };
  const entry = (id: string, label: string, hash: string | null, status: CatalogueEntry['status'] = 'ready'): CatalogueEntry => ({
    id, kind: 'food', status, translations: { fr: { label, aliases: [] } },
    image: hash ? { hash, provenance: 'ai', source: 'fixture', license: 'test' } : null,
  });
  const save = (value: CatalogueEntry, revision: number) => call(`/api/admin/entries/${value.id}`, 'PUT', JSON.stringify({ expectedRevision: revision, entry: value }));
  const catalogue = async () => manifestSchema.parse(await (await call('/api/catalogue')).json()).entries;
  const listing = async () => z.object({ entries: z.array(z.object({ revision: z.number(), entry: entrySchema })) }).parse(await (await call('/api/admin/entries')).json()).entries;
  return { runtime, db, images: bindings.IMAGES, call, upload, entry, save, catalogue, listing };
}

test('saving an illustrated entry publishes it at once', async () => {
  const s = await setup();
  try {
    const hash = await s.upload();
    const saved = await s.save(s.entry('tomate', 'Tomate', hash), 0);
    assert.equal(saved.status, 200, await saved.clone().text());
    assert.deepEqual(z.object({ revision: z.number(), published: z.boolean() }).parse(await saved.json()), { revision: 1, published: true });
    const [published] = await s.catalogue();
    assert.equal(published.id, 'tomate');
    assert.equal(published.image?.hash, hash);
    // The edit goes live too.
    assert.equal((await s.save({ ...s.entry('tomate', 'Tomate', hash), translations: { fr: { label: 'Tomate', aliases: ['Tomates'] } } }, 1)).status, 200);
    assert.deepEqual((await s.catalogue())[0].translations.fr.aliases, ['Tomates']);
  } finally { await s.runtime.dispose(); }
});

test('an entry without an image stays a draft, out of the catalogue', async () => {
  const s = await setup();
  try {
    assert.equal((await s.save(s.entry('poivre', 'Poivre', null), 0)).status, 400, 'ready needs an image');
    const saved = await s.save(s.entry('poivre', 'Poivre', null, 'draft'), 0);
    assert.equal(saved.status, 200);
    assert.equal(z.object({ published: z.boolean() }).parse(await saved.json()).published, false);
    assert.deepEqual(await s.catalogue(), []);
    assert.equal((await s.listing())[0].entry.status, 'draft');
  } finally { await s.runtime.dispose(); }
});

test('archived is no longer a status an admin can save', async () => {
  const s = await setup();
  try {
    assert.equal((await s.save(s.entry('sel', 'Sel', await s.upload(), 'archived'), 0)).status, 400);
    assert.deepEqual(await s.listing(), []);
  } finally { await s.runtime.dispose(); }
});

test('a name already published elsewhere blocks the save before anything is written', async () => {
  const s = await setup();
  try {
    const hash = await s.upload();
    assert.equal((await s.save(s.entry('ail', 'Ail', hash), 0)).status, 200);
    const clash = await s.save(s.entry('ail-rose', 'Ail', hash), 0);
    assert.equal(clash.status, 409);
    assert.match(z.object({ error: z.string() }).parse(await clash.json()).error, /Ail/);
    assert.deepEqual((await s.listing()).map(row => row.entry.id), ['ail']);
  } finally { await s.runtime.dispose(); }
});

test('deleting an entry erases it and removes it from the catalogue', async () => {
  const s = await setup();
  try {
    const hash = await s.upload();
    assert.equal((await s.save(s.entry('oignon', 'Oignon', hash), 0)).status, 200);
    assert.equal((await s.save(s.entry('ail', 'Ail', hash), 0)).status, 200);
    // A pending image request and a linked contribution must not block the deletion.
    assert.equal((await s.call('/api/admin/generations', 'POST', JSON.stringify({ entryId: 'oignon', expectedRevision: 1 }))).status, 201);
    await s.db.prepare("INSERT INTO contributions(kind,name,normalized_name,language,status,entry_id,created_at,resolved_at) VALUES('food','Oignon','oignon','fr','resolved','oignon','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')").run();
    // A running analysis batch waiting for this entry's image must still be able to finish.
    await s.db.prepare("INSERT INTO contribution_batches(id,status,model,effort,created_at) VALUES('b1','running','m','low','2026-01-01T00:00:00.000Z')").run();
    await s.db.prepare("INSERT INTO contribution_batch_items(batch_id,contribution_id,status,entry_id,image_status) SELECT 'b1',id,'done','oignon','waiting' FROM contributions WHERE entry_id='oignon'").run();
    assert.equal((await s.call('/api/admin/entries/oignon?revision=2', 'DELETE')).status, 409, 'a stale revision is refused');
    const removed = await s.call('/api/admin/entries/oignon?revision=1', 'DELETE');
    assert.equal(removed.status, 200, await removed.clone().text());
    assert.deepEqual((await s.listing()).map(row => row.entry.id), ['ail']);
    assert.deepEqual((await s.catalogue()).map(entry => entry.id), ['ail']);
    assert.deepEqual(await s.db.prepare("SELECT entry_id,image_status FROM contribution_batch_items WHERE batch_id='b1'").first(), { entry_id: null, image_status: 'cancelled' });
    // The name it had resolved is back in the queue, so it can be proposed, linked or rejected again.
    assert.deepEqual(await s.db.prepare("SELECT status,entry_id,resolved_at FROM contributions WHERE normalized_name='oignon'").first(), { status: 'pending', entry_id: null, resolved_at: null });
    assert.equal((await s.call('/api/admin/entries/oignon?revision=1', 'DELETE')).status, 409, 'already gone');
    // The id is free again.
    assert.equal((await s.save(s.entry('oignon', 'Oignon', hash), 0)).status, 200);
  } finally { await s.runtime.dispose(); }
});

test('regenerating a published entry keeps the published version until it is saved again', async () => {
  const s = await setup();
  try {
    const first = await s.upload(), second = await s.upload();
    assert.equal((await s.save(s.entry('basilic', 'Basilic', first), 0)).status, 200);
    const requested = await s.call('/api/admin/generations', 'POST', JSON.stringify({ entryId: 'basilic', expectedRevision: 1 }));
    assert.equal(requested.status, 201, await requested.clone().text());
    const { id } = z.object({ id: z.string() }).parse(await requested.json());
    assert.equal(await completeImageJob(s.db, { id, entry_id: 'basilic', entry_revision: 1 }, null, { hash: second, provenance: 'ai', source: 'fixture', license: 'test' }, 'test'), true);
    const [row] = await s.listing();
    assert.equal(row.entry.status, 'draft', 'the new image awaits review');
    assert.equal(row.entry.image?.hash, second);
    // Another save republishes the catalogue: the draft keeps its published version.
    assert.equal((await s.save(s.entry('menthe', 'Menthe', first), 0)).status, 200);
    assert.equal((await s.catalogue()).find(entry => entry.id === 'basilic')?.image?.hash, first);
    assert.equal((await s.save({ ...row.entry, status: 'ready' }, row.revision)).status, 200);
    assert.equal((await s.catalogue()).find(entry => entry.id === 'basilic')?.image?.hash, second);
  } finally { await s.runtime.dispose(); }
});

test('migration 0016 turns archived entries and ready entries without an available image into drafts', async () => {
  const before = migrationFiles().filter(file => file < '0016');
  const s = await setup(before);
  try {
    const archived = { id: 'old', kind: 'food', status: 'archived', image: null, translations: { fr: { label: 'Vieux', aliases: [] } } };
    await s.db.prepare('INSERT INTO entries(id,revision,document,updated_at) VALUES(?,3,?,?)').bind('old', JSON.stringify(archived), '2026-01-01T00:00:00.000Z').run();
    const blank = { id: 'blank', kind: 'food', status: 'ready', image: { hash: 'e'.repeat(64), provenance: 'ai', source: 'x', license: 'x' }, translations: { fr: { label: 'Vide', aliases: [] } } };
    await s.db.prepare('INSERT INTO entries(id,revision,document,updated_at) VALUES(?,1,?,?)').bind('blank', JSON.stringify(blank), '2026-01-01T00:00:00.000Z').run();
    await applyMigrations(s.db, migrationFiles().filter(file => file >= '0016'));
    const row = await s.db.prepare('SELECT revision,document FROM entries WHERE id=?').bind('old').first<{ revision: number; document: string }>();
    assert.equal(row?.revision, 4);
    assert.equal(entrySchema.parse(JSON.parse(row!.document)).status, 'draft');
    const missing = await s.db.prepare('SELECT document FROM entries WHERE id=?').bind('blank').first<{ document: string }>();
    assert.equal(entrySchema.parse(JSON.parse(missing!.document)).status, 'draft', 'a ready entry whose image is not available would block publication');
  } finally { await s.runtime.dispose(); }
});

test('migration 0017 switches only the former French default style to English', async () => {
  const s = await setup(migrationFiles().filter(file => file < '0017'));
  try {
    const french = 'Photographie culinaire réaliste en studio, sujet entier centré, vue trois-quarts, couleurs naturelles, lumière douce, texture détaillée. Un seul sujet, sans emballage, texte, logo, décor ni ombre portée. Fond véritablement transparent (canal alpha), jamais blanc ni damier dessiné. Garder au moins 10 % de marge transparente autour du sujet. PNG carré.';
    await s.db.prepare('INSERT INTO settings(id,revision,document) VALUES(1,4,?)').bind(JSON.stringify({ ...defaultSettings, style: french })).run();
    await applyMigrations(s.db, migrationFiles().filter(file => file >= '0017'));
    const row = await s.db.prepare('SELECT revision,document FROM settings WHERE id=1').first<{ revision: number; document: string }>();
    assert.equal(row?.revision, 5);
    assert.equal(JSON.parse(row!.document).style, defaultSettings.style);
    assert.match(defaultSettings.style, /^Realistic studio food photography/);
    await s.db.prepare('UPDATE settings SET document=json_set(document,\'$.style\',\'Mon style\') WHERE id=1').run();
    await applyMigrations(s.db, migrationFiles().filter(file => file.startsWith('0017')));
    assert.equal(JSON.parse((await s.db.prepare('SELECT document FROM settings WHERE id=1').first<{ document: string }>())!.document).style, 'Mon style');
  } finally { await s.runtime.dispose(); }
});

test('an unchanged save does not write another snapshot, and an image not yet uploaded cannot be published', async () => {
  const s = await setup();
  try {
    const hash = await s.upload();
    assert.equal((await s.save(s.entry('sel', 'Sel', hash), 0)).status, 200);
    const count = async () => (await s.db.prepare('SELECT COUNT(*) AS n FROM snapshots').first<{ n: number }>())!.n;
    const before = await count();
    assert.equal((await s.save(s.entry('sel', 'Sel', hash), 1)).status, 200);
    assert.equal(await count(), before, 'nothing visible changed');
    assert.equal((await s.save(s.entry('poivre', 'Poivre', 'f'.repeat(64)), 0)).status, 400);
    assert.equal((await s.call('/api/admin/republish', 'POST')).status, 200);
  } finally { await s.runtime.dispose(); }
});

test('an edit made while an image is being regenerated keeps the request', async () => {
  const s = await setup();
  try {
    const first = await s.upload(), second = await s.upload();
    assert.equal((await s.save(s.entry('thym', 'Thym', first), 0)).status, 200);
    const { id } = z.object({ id: z.string() }).parse(await (await s.call('/api/admin/generations', 'POST', JSON.stringify({ entryId: 'thym', expectedRevision: 1 }))).json());
    assert.equal((await s.save({ ...s.entry('thym', 'Thym', first), translations: { fr: { label: 'Thym', aliases: ['Thym frais'] } } }, 1)).status, 200);
    const job = await s.db.prepare('SELECT entry_revision FROM generation_jobs WHERE id=?').bind(id).first<{ entry_revision: number }>();
    assert.equal(job?.entry_revision, 2);
    assert.equal(await completeImageJob(s.db, { id, entry_id: 'thym', entry_revision: 2 }, null, { hash: second, provenance: 'ai', source: 'fixture', license: 'test' }, 'test'), true);
    const [row] = await s.listing();
    assert.deepEqual([row.entry.status, row.entry.image?.hash, row.entry.translations.fr.aliases], ['draft', second, ['Thym frais']]);
    assert.deepEqual((await s.catalogue())[0].translations.fr.aliases, ['Thym frais'], 'the edit stays published meanwhile');
  } finally { await s.runtime.dispose(); }
});

test('images nothing uses any more are removed after the grace period, used ones are kept', async () => {
  const s = await setup();
  try {
    const published = await s.upload(), current = await s.upload(), orphan = await s.upload(), recent = await s.upload(), photo = await s.upload(), original = await s.upload();
    assert.equal((await s.save(s.entry('thym', 'Thym', null, 'draft'), 0)).status, 200);
    assert.equal((await s.save(s.entry('sel', 'Sel', published), 0)).status, 200);
    // The entry now shows another image; the first one stays in the kept snapshot.
    assert.equal((await s.save(s.entry('sel', 'Sel', current), 1)).status, 200);
    await s.db.prepare("INSERT INTO contributions(kind,name,normalized_name,language,created_at) VALUES('food','Poivre','poivre','fr','2026-01-01T00:00:00.000Z')").run();
    await s.db.prepare("INSERT INTO contribution_photos(contribution_id,hash,object_key,size,width,height,status,created_at) SELECT id,?,?,1,32,32,'pending','2026-01-01T00:00:00.000Z' FROM contributions WHERE normalized_name='poivre'").bind(original, photo).run();
    const now = Date.now();
    await s.db.prepare('UPDATE media SET created_at=? WHERE hash<>?').bind(new Date(now - MEDIA_GRACE_MS - 1000).toISOString(), recent).run();
    assert.deepEqual(await pruneUnusedMedia({ DB: s.db, IMAGES: s.images }, now), [orphan]);
    const kept = (await s.db.prepare('SELECT hash FROM media').all<{ hash: string }>()).results.map(row => row.hash).sort();
    assert.deepEqual(kept, [published, current, recent, photo, original].sort());
    assert.equal(await s.images.head(`${orphan}.png`), null);
    assert.ok(await s.images.head(`${current}.png`));
    assert.deepEqual(await pruneUnusedMedia({ DB: s.db, IMAGES: s.images }, now), [], 'nothing left to remove');
  } finally { await s.runtime.dispose(); }
});
