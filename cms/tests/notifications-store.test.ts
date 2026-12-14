import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations } from './migrations';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { defaultNotificationSettings } from '../src/notifications/settings';
import {
  acquireLease, loadNotificationSettings, loadNotificationState, loadPendingRequests, markNotified, notifiedKeys,
  markPendingNotified, pruneNotified, recordFailure, recordSuccess, releaseLease, saveNotificationSettings, takeDirty,
} from '../src/notifications/store';

async function withDb(run: (db: D1Database) => Promise<void>): Promise<void> {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default{fetch(){return new Response("test")}}', d1Databases: ['DB'], compatibilityDate: '2026-10-29' }));
  try {
    const { DB: db } = await runtime.getBindings<{ DB: D1Database }>();
    await applyMigrations(db);
    await run(db);
  } finally { await runtime.dispose(); }
}

async function addContribution(db: D1Database, name: string, status = 'pending', kind = 'food'): Promise<number> {
  const row = await db.prepare('INSERT INTO contributions(kind,name,normalized_name,language,status,created_at) VALUES(?,?,?,?,?,?) RETURNING id')
    .bind(kind, name, name.toLowerCase(), 'fr', status, '2026-12-04T08:00:00.000Z').first<{ id: number }>();
  return row!.id;
}

async function addPhoto(db: D1Database, id: number, status: string): Promise<void> {
  await db.prepare('INSERT INTO contribution_photos(contribution_id,hash,object_key,size,width,height,status,created_at) VALUES(?,?,?,1,512,512,?,?)').bind(id, `hash-${id}`, `photos/${id}`, status, '2026-12-04T08:00:00.000Z').run();
}

test('pending requests count each contribution once', async () => {
  await withDb(async db => {
    const plain = await addContribution(db, 'Ail');
    const withPhoto = await addContribution(db, 'Fouet', 'pending', 'tool');
    const uploading = await addContribution(db, 'Poire');
    const resolved = await addContribution(db, 'Sel', 'resolved');
    await addPhoto(db, withPhoto, 'pending');
    await addPhoto(db, uploading, 'uploading');
    await addPhoto(db, resolved, 'pending');
    const requests = await loadPendingRequests(db);
    assert.deepEqual(requests.map(request => [request.contributionId, request.kind, request.itemKind, request.name]), [
      [plain, 'name', 'food', 'Ail'], [withPhoto, 'photo', 'tool', 'Fouet'], [uploading, 'name', 'food', 'Poire'],
    ]);
    assert.equal(requests[0]!.language, 'fr');
    assert.equal(requests[0]!.createdAt, '2026-12-04T08:00:00.000Z');
  });
});

test('re-pending request is new again', async () => {
  await withDb(async db => {
    const id = await addContribution(db, 'Ail');
    await markNotified(db, await loadPendingRequests(db), '2026-12-04T09:00:00.000Z');
    assert.deepEqual([...await notifiedKeys(db)], [`${id}:name`]);
    await pruneNotified(db);
    assert.deepEqual([...await notifiedKeys(db)], [`${id}:name`]);
    await db.prepare("UPDATE contributions SET status='resolved' WHERE id=?").bind(id).run();
    await pruneNotified(db);
    await db.prepare("UPDATE contributions SET status='pending' WHERE id=?").bind(id).run();
    assert.equal((await notifiedKeys(db)).has(`${id}:name`), false);
  });
});

test('photo upgrade is new', async () => {
  await withDb(async db => {
    const id = await addContribution(db, 'Ail');
    await markNotified(db, await loadPendingRequests(db), '2026-12-04T09:00:00.000Z');
    await addPhoto(db, id, 'pending');
    await pruneNotified(db);
    const keys = await notifiedKeys(db);
    assert.equal(keys.has(`${id}:photo`), false);
    assert.equal(keys.has(`${id}:name`), false);
  });
});

test('password is write-only and kept when omitted', async () => {
  await withDb(async db => {
    const initial = await loadNotificationSettings(db);
    assert.deepEqual(initial, { settings: defaultNotificationSettings, passwordConfigured: false, password: null });
    const settings = { ...defaultNotificationSettings, enabled: true, smtpHost: 'smtp.example.test' };
    await saveNotificationSettings(db, settings, 'secret');
    let loaded = await loadNotificationSettings(db);
    assert.deepEqual(loaded.settings, settings);
    assert.equal(loaded.passwordConfigured, true);
    assert.equal(loaded.password, 'secret');
    await saveNotificationSettings(db, { ...settings, smtpPort: 2465 }, undefined);
    loaded = await loadNotificationSettings(db);
    assert.equal(loaded.settings.smtpPort, 2465);
    assert.equal(loaded.password, 'secret');
    await saveNotificationSettings(db, settings, null);
    loaded = await loadNotificationSettings(db);
    assert.equal(loaded.passwordConfigured, false);
    assert.equal(loaded.password, null);
    const audit = await db.prepare("SELECT action,entity_id FROM audit WHERE action='notification_settings_set'").all<{ action: string; entity_id: string }>();
    assert.equal(audit.results.length, 3);
    assert.ok(!JSON.stringify(audit.results).includes('secret'));
  });
});

test('corrupt stored settings fall back to disabled defaults', async () => {
  await withDb(async db => {
    await db.prepare("INSERT INTO notification_settings(id,document,smtp_password,updated_at) VALUES(1,?,?,'now')").bind('{"enabled":true,"smtpPort":25}', 'pw').run();
    const loaded = await loadNotificationSettings(db);
    assert.deepEqual(loaded.settings, { ...defaultNotificationSettings, enabled: false });
    await db.prepare("UPDATE notification_settings SET document='not json'").run();
    assert.equal((await loadNotificationSettings(db)).settings.enabled, false);
  });
});

test('lease is exclusive until expiry', async () => {
  await withDb(async db => {
    const now = new Date('2026-12-04T10:00:00.000Z');
    assert.equal(await acquireLease(db, 'a', now, 60_000), true);
    assert.equal(await acquireLease(db, 'b', new Date(now.getTime() + 30_000), 60_000), false);
    assert.equal(await acquireLease(db, 'b', new Date(now.getTime() + 61_000), 60_000), true);
    await releaseLease(db, 'a');
    assert.equal(await acquireLease(db, 'c', new Date(now.getTime() + 62_000), 60_000), false);
    await releaseLease(db, 'b');
    assert.equal(await acquireLease(db, 'c', new Date(now.getTime() + 62_000), 60_000), true);
  });
});

test('failure and success update the state', async () => {
  await withDb(async db => {
    assert.deepEqual(await loadNotificationState(db), { lastSentAt: null, lastDailyDate: null, consecutiveFailures: 0, lastAttemptAt: null, lastError: null, lastErrorAt: null, dirty: true });
    await recordFailure(db, '2026-12-04T10:00:00.000Z', 'x'.repeat(500));
    await recordFailure(db, '2026-12-04T10:05:00.000Z', 'boom');
    let state = await loadNotificationState(db);
    assert.equal(state.consecutiveFailures, 2);
    assert.equal(state.lastAttemptAt, '2026-12-04T10:05:00.000Z');
    assert.equal(state.lastError, 'boom');
    assert.equal(state.lastErrorAt, '2026-12-04T10:05:00.000Z');
    await recordFailure(db, '2026-12-04T10:06:00.000Z', 'y'.repeat(500));
    assert.equal((await loadNotificationState(db)).lastError?.length, 300);
    await recordSuccess(db, '2026-12-04T11:00:00.000Z', '2026-12-04');
    state = await loadNotificationState(db);
    assert.deepEqual(state, { lastSentAt: '2026-12-04T11:00:00.000Z', lastDailyDate: '2026-12-04', consecutiveFailures: 0, lastAttemptAt: '2026-12-04T11:00:00.000Z', lastError: null, lastErrorAt: null, dirty: true });
    await recordSuccess(db, '2026-12-04T12:00:00.000Z', null);
    assert.equal((await loadNotificationState(db)).lastDailyDate, '2026-12-04');
  });
});

async function dirty(db: D1Database): Promise<number> {
  return (await db.prepare('SELECT dirty FROM notification_state WHERE id=1').first<{ dirty: number }>())!.dirty;
}

test('request changes mark the notification state dirty', async () => {
  await withDb(async db => {
    assert.equal(await dirty(db), 1);
    await takeDirty(db);
    assert.equal(await dirty(db), 0);
    const id = await addContribution(db, 'Ail');
    assert.equal(await dirty(db), 1, 'insert into contributions');
    await takeDirty(db);
    await db.prepare("UPDATE contributions SET status='resolved' WHERE id=?").bind(id).run();
    assert.equal(await dirty(db), 1, 'status update on contributions');
    await takeDirty(db);
    await db.prepare("UPDATE contributions SET name='Ail rose' WHERE id=?").bind(id).run();
    assert.equal(await dirty(db), 0, 'other columns leave the flag alone');
    await addPhoto(db, id, 'uploading');
    assert.equal(await dirty(db), 1, 'insert into contribution_photos');
    await takeDirty(db);
    await db.prepare("UPDATE contribution_photos SET status='pending' WHERE contribution_id=?").bind(id).run();
    assert.equal(await dirty(db), 1, 'status update on contribution_photos');
    await takeDirty(db);
    await saveNotificationSettings(db, defaultNotificationSettings, undefined);
    assert.equal(await dirty(db), 1, 'saving the settings');
  });
});

test('takeDirty clears the flag and returns the state', async () => {
  await withDb(async db => {
    await recordSuccess(db, '2026-12-04T11:00:00.000Z', '2026-12-04');
    const state = await takeDirty(db);
    assert.equal(state.lastSentAt, '2026-12-04T11:00:00.000Z');
    assert.equal(state.lastDailyDate, '2026-12-04');
    assert.equal(state.dirty, false);
    assert.equal((await loadNotificationState(db)).dirty, false);
  });
});

test('markPendingNotified marks the whole backlog with the request kinds, keeping earlier marks', async () => {
  await withDb(async db => {
    const plain = await addContribution(db, 'Ail');
    const withPhoto = await addContribution(db, 'Fouet', 'pending', 'tool');
    const uploading = await addContribution(db, 'Poire');
    const resolved = await addContribution(db, 'Sel', 'resolved');
    await addPhoto(db, withPhoto, 'pending');
    await addPhoto(db, uploading, 'uploading');
    await markNotified(db, (await loadPendingRequests(db)).filter(request => request.contributionId === plain), '2026-12-04T08:30:00.000Z');
    await markPendingNotified(db, '2026-12-04T09:00:00.000Z');
    const expected = (await loadPendingRequests(db)).map(request => `${request.contributionId}:${request.kind}`).sort();
    assert.deepEqual([...await notifiedKeys(db)].sort(), expected);
    assert.equal((await notifiedKeys(db)).has(`${resolved}:name`), false);
    const kept = await db.prepare('SELECT notified_at FROM notification_seen WHERE contribution_id=?').bind(plain).first<{ notified_at: string }>();
    assert.equal(kept!.notified_at, '2026-12-04T08:30:00.000Z');
  });
});

test('the dirty triggers write only when the flag is clear', async () => {
  await withDb(async db => {
    const insert = (name: string) => db.prepare("INSERT INTO contributions(kind,name,normalized_name,language,status,created_at) VALUES('food',?,?,'fr','pending','2026-12-04T08:00:00.000Z')").bind(name, name.toLowerCase()).run();
    // D1 reports trigger writes in meta.changes, so callers that count rows must not rely on it for these tables.
    assert.equal((await insert('Ail')).meta.changes, 1, 'flag already set: the trigger writes nothing');
    await takeDirty(db);
    assert.equal((await insert('Poire')).meta.changes, 2, 'flag clear: one extra write');
    assert.equal((await insert('Sel')).meta.changes, 1);
  });
});
