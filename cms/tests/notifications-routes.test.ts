import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations } from './migrations';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { defaultNotificationSettings, type NotificationSettings } from '../src/notifications/settings';
import { notificationRoutes } from '../src/notifications/routes';
import type { MailSender } from '../src/notifications/smtp';
import { loadNotificationSettings, loadPendingRequests, notifiedKeys, recordFailure } from '../src/notifications/store';

async function withDb(run: (db: D1Database) => Promise<void>): Promise<void> {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default{fetch(){return new Response("test")}}', d1Databases: ['DB'], compatibilityDate: '2026-10-29' }));
  try {
    const { DB: db } = await runtime.getBindings<{ DB: D1Database }>();
    await applyMigrations(db);
    await run(db);
  } finally { await runtime.dispose(); }
}

const complete: NotificationSettings = { ...defaultNotificationSettings, enabled: true, recipient: 'admin@example.com', fromAddress: 'cms@example.com', smtpHost: 'smtp.example.com' };
const noSend: MailSender = async () => { throw new Error('must not send'); };

interface Payload { settings: NotificationSettings; passwordConfigured: boolean; state: { lastError: string | null }; error?: string }

async function readPayload(response: Response | null): Promise<Payload> {
  // SAFETY: the routes under test always answer with JSON shaped like Payload; fields are asserted individually below.
  return (await response!.json()) as Payload;
}

/** `body` is the raw request text; use `JSON.stringify` for JSON bodies. */
async function call(db: D1Database, method: string, path: string, body?: string, actor: 'admin' | 'automation' = 'admin', send: MailSender = noSend): Promise<Response | null> {
  const request = new Request(`https://cms.example.com${path}`, { method, body });
  return notificationRoutes(request, { DB: db }, actor, send);
}

interface UpdateBody { settings: NotificationSettings; password?: string | null }

async function put(db: D1Database, body: UpdateBody): Promise<Response | null> {
  return call(db, 'PUT', '/api/admin/notifications', JSON.stringify(body));
}

async function addPending(db: D1Database, name: string, photo = false): Promise<void> {
  const row = await db.prepare('INSERT INTO contributions(kind,name,normalized_name,language,status,created_at) VALUES(?,?,?,?,?,?) RETURNING id')
    .bind('food', name, name.toLowerCase(), 'fr', 'pending', '2026-12-04T08:00:00.000Z').first<{ id: number }>();
  if (photo) await db.prepare("INSERT INTO contribution_photos(contribution_id,hash,object_key,size,width,height,status,created_at) VALUES(?,?,?,1,512,512,'pending',?)").bind(row!.id, `h${row!.id}`, `p/${row!.id}`, '2026-12-04T08:00:00.000Z').run();
}

test('unrelated paths fall through', async () => {
  await withDb(async db => { assert.equal(await call(db, 'GET', '/api/admin/entries'), null); });
});

test('non-admin gets 403 on every route', async () => {
  await withDb(async db => {
    for (const [method, path] of [['GET', '/api/admin/notifications'], ['PUT', '/api/admin/notifications'], ['POST', '/api/admin/notifications/test']]) {
      const response = await call(db, method!, path!, method === 'GET' ? undefined : '{}', 'automation');
      assert.equal(response?.status, 403);
      assert.deepEqual(await response!.json(), { error: 'Administration requise.' });
    }
  });
});

test('GET returns defaults, state and pending counts without any password', async () => {
  await withDb(async db => {
    await addPending(db, 'Ail');
    await addPending(db, 'Poire', true);
    const response = await call(db, 'GET', '/api/admin/notifications');
    const payload = await readPayload(response);
    assert.equal(response!.status, 200);
    assert.deepEqual(payload, {
      settings: defaultNotificationSettings, passwordConfigured: false,
      state: { lastSentAt: null, lastError: null, lastErrorAt: null }, pending: { names: 1, photos: 1 },
    });
  });
});

test('PUT saves settings and password, never echoing the password', async () => {
  await withDb(async db => {
    const response = await put(db, { settings: complete, password: 's3cret pass' });
    const text = await response!.text();
    assert.equal(response!.status, 200);
    assert.ok(!text.includes('s3cret'));
    const payload = await readPayload(new Response(text));
    assert.deepEqual(payload.settings, complete);
    assert.equal(payload.passwordConfigured, true);
    assert.equal((await loadNotificationSettings(db)).password, 's3cret pass');
    // Omitted password keeps it; null clears it.
    await put(db, { settings: complete });
    assert.equal((await loadNotificationSettings(db)).password, 's3cret pass');
    const cleared = await put(db, { settings: complete, password: null });
    assert.equal((await readPayload(cleared)).passwordConfigured, false);
  });
});

test('PUT refuses invalid bodies', async () => {
  await withDb(async db => {
    const bad = [
      JSON.stringify({ settings: complete, extra: 1 }),
      JSON.stringify({ settings: { ...complete, extra: 1 } }),
      JSON.stringify({ settings: { ...complete, smtpPort: 25 } }),
      JSON.stringify({ settings: complete, password: '' }),
      JSON.stringify({ settings: complete, password: 'x'.repeat(401) }),
      JSON.stringify({ settings: complete, password: 'tab	here' }),
      JSON.stringify({ settings: complete, password: 'accentué' }),
      'not json',
    ];
    for (const body of bad) {
      const response = await call(db, 'PUT', '/api/admin/notifications', body);
      assert.equal(response!.status, 400, body);
    }
    const huge = await call(db, 'PUT', '/api/admin/notifications', 'x'.repeat(20000));
    assert.equal(huge!.status, 413);
  });
});

test('PUT refuses enabling incomplete settings', async () => {
  await withDb(async db => {
    const response = await put(db, { settings: { ...complete, smtpHost: '' } });
    assert.equal(response!.status, 400);
    assert.deepEqual(await response!.json(), { error: 'Complétez le destinataire, l’expéditeur et le serveur SMTP.' });
    const saved = await put(db, { settings: { ...complete, enabled: false, smtpHost: '' } });
    assert.equal(saved!.status, 200);
  });
});

test('enabling marks the current backlog notified, once', async () => {
  await withDb(async db => {
    await addPending(db, 'Ail');
    await addPending(db, 'Poire', true);
    await put(db, { settings: { ...complete, enabled: false } });
    assert.equal((await notifiedKeys(db)).size, 0);
    await put(db, { settings: complete });
    assert.equal((await notifiedKeys(db)).size, 2);
    // A request arriving while enabled stays unnotified when settings are saved again.
    await addPending(db, 'Sel');
    await put(db, { settings: { ...complete, intervalMinutes: 30 } });
    assert.equal((await notifiedKeys(db)).size, 2);
    assert.equal((await loadPendingRequests(db)).length, 3);
  });
});

test('test mail sends with stored settings and reports failures redacted', async () => {
  await withDb(async db => {
    const missing = await call(db, 'POST', '/api/admin/notifications/test');
    assert.equal(missing!.status, 400);
    await put(db, { settings: complete, password: 'hunter2hunter2' });
    const seen: unknown[] = [];
    const ok = await call(db, 'POST', '/api/admin/notifications/test', undefined, 'admin', async (settings, password, mail) => { seen.push({ host: settings.smtpHost, password, mail }); });
    assert.equal(ok!.status, 200);
    assert.deepEqual(await ok!.json(), { sent: true });
    assert.deepEqual(seen, [{ host: 'smtp.example.com', password: 'hunter2hunter2', mail: { subject: 'Mealie CMS : e-mail de test', text: 'Les notifications du CMS fonctionnent.' } }]);
    const failed = await call(db, 'POST', '/api/admin/notifications/test', undefined, 'admin', async () => { throw new Error('AUTH failed for hunter2hunter2'); });
    assert.equal(failed!.status, 502);
    const text = await failed!.text();
    assert.ok(!text.includes('hunter2'));
    assert.deepEqual(JSON.parse(text), { error: 'AUTH failed for ***' });
  });
});

test('GET redacts a stored error that contains the password', async () => {
  await withDb(async db => {
    await put(db, { settings: complete, password: 'hunter2hunter2' });
    await recordFailure(db, '2026-12-04T09:00:00.000Z', 'bad login hunter2hunter2');
    const payload = await readPayload(await call(db, 'GET', '/api/admin/notifications'));
    assert.equal(payload.state.lastError, 'bad login ***');
  });
});

test('a failed backlog marking leaves notifications disabled and a retry still marks it', async () => {
  await withDb(async db => {
    await addPending(db, 'Ail');
    await db.prepare('DROP TABLE notification_seen').run();
    // The route throws; the worker turns it into a generic 500.
    await assert.rejects(put(db, { settings: complete }), /notification_seen/);
    assert.equal((await loadNotificationSettings(db)).settings.enabled, false);
    await db.prepare(`CREATE TABLE notification_seen (contribution_id INTEGER NOT NULL REFERENCES contributions(id),
      kind TEXT NOT NULL CHECK(kind IN ('name','photo')), notified_at TEXT NOT NULL, PRIMARY KEY(contribution_id, kind))`).run();
    const retried = await put(db, { settings: complete });
    assert.equal(retried!.status, 200);
    assert.equal((await loadNotificationSettings(db)).settings.enabled, true);
    assert.equal((await notifiedKeys(db)).size, 1);
  });
});

test('an oversized Content-Length is refused before reading', async () => {
  await withDb(async db => {
    const request = new Request('https://cms.example.com/api/admin/notifications', { method: 'PUT', body: '{}', headers: { 'Content-Length': '9000' } });
    const response = await notificationRoutes(request, { DB: db }, 'admin', noSend);
    assert.equal(response!.status, 413);
  });
});
