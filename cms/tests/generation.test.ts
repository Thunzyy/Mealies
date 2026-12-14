import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations } from './migrations';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { generationRoutes, getSettings } from '../src/generation';

test('generation settings CAS, role boundaries, no daily cap, duplicate jobs and stale completions use real D1', async () => {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default { fetch() { return new Response("test"); } }', d1Databases: ['DB'], compatibilityDate: '2026-10-29' }));
  try {
    const db = await runtime.getD1Database('DB');
    await applyMigrations(db);
    const call = (path: string, method = 'GET', value?: Parameters<typeof JSON.stringify>[0], actor: 'admin' | 'automation' = 'admin') => {
      const options: RequestInit = { method };
      if (method !== 'GET' && value !== undefined) options.body = JSON.stringify(value);
      return generationRoutes(new Request('http://local/api/admin/' + path, options), db, actor, { localExecutor: false });
    };
    const initial = await getSettings(db);
    assert.equal((await call('settings', 'PUT', { revision: 0, settings: { ...initial.settings, acceptContributions: false } }, 'automation'))?.status, 403);
    assert.equal((await call('settings', 'PUT', { revision: 0, settings: { ...initial.settings, acceptContributions: false } }))?.status, 200);
    assert.equal((await call('settings', 'PUT', { revision: 0, settings: initial.settings }))?.status, 409);
    for (const id of ['tofu','miso','tempeh']) await db.prepare('INSERT INTO entries VALUES(?,1,?,?)').bind(id, JSON.stringify({ id, kind: 'food', status: 'draft', translations: { fr: { label: id, aliases: [] } }, image: null }), new Date().toISOString()).run();
    assert.equal((await call('generations', 'POST', { entryId: 'tofu', expectedRevision: 1 }, 'automation'))?.status, 403);
    const concurrent = await Promise.all(Array.from({ length: 5 }, () => call('generations', 'POST', { entryId: 'tofu', expectedRevision: 1 })));
    assert.equal(concurrent.filter(response => response?.status === 201).length, 1);
    assert.equal((await call('generations', 'POST', { entryId: 'miso', expectedRevision: 1 }))?.status, 201);
    assert.equal((await call('generations', 'POST', { entryId: 'tempeh', expectedRevision: 1 }))?.status, 201);
    const jobs = await db.prepare('SELECT id,entry_id FROM generation_jobs').all<{ id: string; entry_id: string }>();
    const tofu = jobs.results.find(row => row.entry_id === 'tofu')!; const miso = jobs.results.find(row => row.entry_id === 'miso')!;
    const image = { hash: 'a'.repeat(64), provenance: 'ai', source: 'Codex', license: 'Generated' };
    assert.equal((await call(`generations/${tofu.id}`, 'PATCH', { action: 'complete', image }, 'automation'))?.status, 409);
    await db.prepare('INSERT INTO media(hash,width,height,size,created_at,uploaded) VALUES(?,32,32,100,?,1)').bind(image.hash, new Date().toISOString()).run();
    assert.equal((await call(`generations/${tofu.id}`, 'PATCH', { action: 'complete', image }, 'automation'))?.status, 200);
    assert.equal((await call(`generations/${tofu.id}`, 'PATCH', { action: 'complete', image }, 'automation'))?.status, 409);
    const saved = await db.prepare('SELECT document,revision FROM entries WHERE id=?').bind('tofu').first<{document: string;revision:number}>();
    assert.equal(saved?.revision, 2); assert.equal(JSON.parse(saved!.document).status, 'draft');
    await db.prepare('UPDATE entries SET revision=2 WHERE id=?').bind('miso').run();
    assert.equal((await call(`generations/${miso.id}`, 'PATCH', { action: 'complete', image }, 'automation'))?.status, 409);
    assert.equal((await db.prepare('SELECT status FROM generation_jobs WHERE id=?').bind(miso.id).first<{status:string}>())?.status, 'pending');
  } finally { await runtime.dispose(); }
});
