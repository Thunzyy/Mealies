import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations } from './migrations';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { DAILY_R2_READS, DAILY_R2_WRITES, MAX_STORAGE_BYTES, reserveImage, reserveOperations } from '../src/limits';

test('real D1 quotas reject concurrent overflow, count failed reservations and permit identical images', async () => {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default { fetch() { return new Response("test"); } }', d1Databases: ['DB'], compatibilityDate: '2026-10-29' }));
  try {
    const db = await runtime.getD1Database('DB');
    await applyMigrations(db, ['0001_catalogue.sql', '0002_usage_limits.sql']);
    assert.equal(await reserveOperations(db, 'read', DAILY_R2_READS - 1), true);
    const reads = await Promise.all(Array.from({ length: 8 }, () => reserveOperations(db, 'read')));
    assert.equal(reads.filter(Boolean).length, 1);
    assert.equal(await reserveOperations(db, 'write', DAILY_R2_WRITES), true);
    assert.equal(await reserveOperations(db, 'write'), false);
    assert.equal(await reserveImage(db, 'first', 32, 32, MAX_STORAGE_BYTES - 100), true);
    const reservations = await Promise.all(Array.from({ length: 8 }, (_, index) => reserveImage(db, `candidate-${index}`, 32, 32, 100)));
    assert.equal(reservations.filter(Boolean).length, 1);
    assert.equal(await reserveImage(db, 'first', 32, 32, MAX_STORAGE_BYTES - 100), true);
    assert.equal(await reserveImage(db, 'overflow', 32, 32, 1), false);
  } finally { await runtime.dispose(); }
});
