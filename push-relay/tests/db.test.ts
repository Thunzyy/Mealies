import test from 'node:test';
import assert from 'node:assert/strict';
import { openSqlite } from '../src/sqlite-db.ts';

test('sqlite adapter applies the migrations', async () => {
  const db = await openSqlite(':memory:');
  const tables = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'd1_%' AND name NOT LIKE 'sqlite_%' ORDER BY name").all<{ name: string }>();
  assert.deepEqual(tables.results.map(row => row.name),
    ['devices', 'instances', 'messages', 'notification_photos', 'revoked_devices', 'seen_events']);
});

test('sqlite adapter batch is atomic', async () => {
  const db = await openSqlite(':memory:');
  const insert = (id: string) => db.prepare('INSERT INTO revoked_devices VALUES (?, ?)').bind(id, 1);
  await assert.rejects(db.batch([insert('a'), insert('a')]));
  assert.equal(await db.prepare('SELECT id FROM revoked_devices').first(), null);
  await db.batch([insert('a'), insert('b')]);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM revoked_devices').first<{ n: number }>())?.n, 2);
});

test('sqlite adapter returns rows from UPDATE … RETURNING and change counts', async () => {
  const db = await openSqlite(':memory:');
  await db.prepare('INSERT INTO instances (id, mode, checked_at) VALUES (?, ?, ?)').bind('x', 'open', 1).run();
  const changed = await db.prepare('UPDATE instances SET mode = ? WHERE id = ? RETURNING id, mode').bind('verified', 'x').all();
  assert.deepEqual(changed.results, [{ id: 'x', mode: 'verified' }]);
  const run = await db.prepare('DELETE FROM instances WHERE id = ?').bind('x').run();
  assert.equal(run.meta.changes, 1);
});
