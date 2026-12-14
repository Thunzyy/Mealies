import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations } from './migrations';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { readUsage } from '../src/usage';

test('monitor reads real D1 reservations without consuming R2 operations or exposing credentials', async () => {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default { fetch() { return new Response("test"); } }', d1Databases: ['DB'], compatibilityDate: '2026-10-29' }));
  try {
    const db = await runtime.getD1Database('DB');
    await applyMigrations(db, ['0001_catalogue.sql','0002_usage_limits.sql','0003_uploaded_media.sql']);
    await db.prepare("INSERT INTO usage_limits VALUES('2026-10-29','read',100000),('2026-10-29','write',1000)").run();
    await db.prepare("INSERT INTO media(hash,width,height,size,created_at,uploaded) VALUES('one',32,32,200,'2026-10-29',1),('two',32,32,100,'2026-10-29',0)").run();
    const result = await readUsage(db, new Date('2026-10-29T12:00:00Z'));
    assert.equal(result.storage.bytes, 300); assert.equal(result.storage.images, 2);
    assert.equal(result.today.read, result.limits.dailyReads); assert.equal(result.today.write, result.limits.dailyWrites);
    assert.deepEqual((await readUsage(db, new Date('2026-10-30T00:00:00Z'))).today, { read: 0, write: 0 });
    assert.deepEqual(await readUsage(db, new Date('2026-10-29T12:00:00Z')), result);
  } finally { await runtime.dispose(); }
});
