import test from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { PNG } from 'pngjs';
import { z } from 'zod';
import worker, { type Env } from '../src/worker';
import { applyMigrations } from './migrations';
import { BANK_MANIFEST_KEY, bankImageKey, syncPublicBank } from '../src/public-bank';
import { manifestSchema, type CatalogueEntry } from '../../shared/catalogue-contract/contract';

async function setup() {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default{fetch(){return new Response("fixture")}}', compatibilityDate: '2026-10-29', d1Databases: ['DB'], r2Buckets: ['IMAGES', 'PUBLIC_BANK'] }));
  const bindings = await runtime.getBindings<Env & { PUBLIC_BANK: R2Bucket }>();
  await applyMigrations(bindings.DB);
  const allow = { limit: async () => ({ success: true }) };
  const env = { ...bindings, ADMIN_TOKEN: 'a'.repeat(64), CONTRIBUTION_LIMIT: allow, AUTH_LIMIT: allow, IMPORT_LIMIT: allow };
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
  const save = (id: string, hash: string, revision: number) => {
    const entry: CatalogueEntry = { id, kind: 'food', status: 'ready', translations: { fr: { label: id, aliases: [] } }, image: { hash, provenance: 'ai', source: 'fixture', license: 'test' } };
    return call(`/api/admin/entries/${id}`, 'PUT', JSON.stringify({ expectedRevision: revision, entry }));
  };
  const bankManifest = async () => { const object = await bindings.PUBLIC_BANK.get(BANK_MANIFEST_KEY); return object ? manifestSchema.parse(await object.json()) : null; };
  return { runtime, bindings, env, call, upload, save, bankManifest };
}

test('the public bank mirrors the publication: images first, then the manifest, then removed images go', async () => {
  const s = await setup();
  try {
    const first = await s.upload(), second = await s.upload(), third = await s.upload();
    assert.equal((await s.save('sel', first, 0)).status, 200);
    assert.equal((await s.save('poivre', second, 0)).status, 200);
    // One copy per run: the manifest waits until every image it names is in the bucket.
    assert.equal(await syncPublicBank(s.bindings, 1), 'pending');
    assert.equal(await s.bankManifest(), null);
    assert.equal(await syncPublicBank(s.bindings, 1), 'published');
    assert.deepEqual((await s.bankManifest())?.entries.map(entry => entry.id).sort(), ['poivre', 'sel']);
    const image = await s.bindings.PUBLIC_BANK.get(bankImageKey(first));
    assert.equal(image?.httpMetadata?.contentType, 'image/png');
    assert.equal(await syncPublicBank(s.bindings), 'current', 'nothing to do until the next publication');
    // A new image replaces the first one: the bank follows and drops the old file.
    assert.equal((await s.save('sel', third, 1)).status, 200);
    assert.equal(await syncPublicBank(s.bindings), 'published');
    assert.equal(await s.bindings.PUBLIC_BANK.head(bankImageKey(first)), null);
    assert.ok(await s.bindings.PUBLIC_BANK.head(bankImageKey(third)));
    assert.equal((await s.bankManifest())?.entries.find(entry => entry.id === 'sel')?.image?.hash, third);
  } finally { await s.runtime.dispose(); }
});

test('adopted user photos never reach the public bank, and a CMS without a bank does nothing', async () => {
  const s = await setup();
  try {
    const own = await s.upload(), adopted = await s.upload();
    assert.equal((await s.save('sel', own, 0)).status, 200);
    assert.equal((await s.save('fouet', adopted, 0)).status, 200);
    await s.bindings.DB.prepare("INSERT INTO contributions(kind,name,normalized_name,language,created_at) VALUES('tool','Fouet','fouet','fr','2026-01-01T00:00:00.000Z')").run();
    await s.bindings.DB.prepare("INSERT INTO contribution_photos(contribution_id,hash,object_key,size,width,height,status,created_at) SELECT id,?,'k',1,32,32,'adopted','2026-01-01T00:00:00.000Z' FROM contributions").bind(adopted).run();
    assert.equal(await syncPublicBank({ DB: s.bindings.DB, IMAGES: s.bindings.IMAGES }), 'disabled');
    assert.equal(await syncPublicBank(s.bindings), 'published');
    assert.deepEqual((await s.bankManifest())?.entries.map(entry => entry.id), ['sel']);
    assert.equal(await s.bindings.PUBLIC_BANK.head(bankImageKey(adopted)), null);
  } finally { await s.runtime.dispose(); }
});
