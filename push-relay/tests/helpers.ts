import { after } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import type { Db } from '../src/db.ts';
import { openSqlite } from '../src/sqlite-db.ts';

const tables = ['notification_photos', 'messages', 'devices', 'revoked_devices', 'seen_events', 'instances'];
let miniflare: Miniflare | undefined;
let d1: Promise<Db> | undefined;
after(() => miniflare?.dispose());

async function openD1(): Promise<Db> {
  miniflare = new Miniflare(convertV4MiniflareOptions({ modules: true,
    script: 'export default { fetch() { return new Response(null) } }', d1Databases: ['DB'], compatibilityDate: '2026-10-29' }));
  const db = await miniflare.getD1Database('DB');
  for (const file of readdirSync('migrations').sort()) {
    const sql = readFileSync('migrations/' + file, 'utf8').replace(/--[^\n]*/g, '');
    await db.batch(sql.split(';').filter(part => part.trim()).map(part => db.prepare(part)));
  }
  return db;
}

/** Each relay test runs on the Node SQLite adapter and on Miniflare's D1. */
export const backends: [string, () => Promise<Db>][] = [
  ['sqlite', () => openSqlite(':memory:')],
  ['d1', async () => {
    d1 ??= openD1();
    const db = await d1;
    await db.batch(tables.map(table => db.prepare('DELETE FROM ' + table)));
    return db;
  }],
];

export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const pushToken = (n: number) => `ExponentPushToken[device${n}]`;
