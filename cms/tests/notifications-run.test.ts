import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations } from './migrations';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { defaultNotificationSettings, type NotificationSettings } from '../src/notifications/settings';
import { loadNotificationState, loadPendingRequests, markNotified, notifiedKeys, recordFailure, saveNotificationSettings } from '../src/notifications/store';
import { runNotifications } from '../src/notifications/run';
import type { MailSender } from '../src/notifications/smtp';

const NOW = new Date('2026-12-04T10:00:00.000Z');

async function withDb(run: (db: D1Database) => Promise<void>): Promise<void> {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default{fetch(){return new Response("test")}}', d1Databases: ['DB'], compatibilityDate: '2026-10-29' }));
  try {
    const { DB: db } = await runtime.getBindings<{ DB: D1Database }>();
    await applyMigrations(db);
    await run(db);
  } finally { await runtime.dispose(); }
}

const enabled: NotificationSettings = { ...defaultNotificationSettings, enabled: true, rhythm: 'immediate', recipient: 'to@example.com', fromAddress: 'from@example.com', smtpHost: 'smtp.example.com' };

async function configure(db: D1Database, overrides: Partial<NotificationSettings> = {}, password: string | null = 'pw'): Promise<void> {
  await saveNotificationSettings(db, { ...enabled, ...overrides }, password);
}

async function addContribution(db: D1Database, name: string): Promise<number> {
  const row = await db.prepare('INSERT INTO contributions(kind,name,normalized_name,language,status,created_at) VALUES(?,?,?,?,?,?) RETURNING id')
    .bind('food', name, name.toLowerCase(), 'fr', 'pending', '2026-12-04T08:00:00.000Z').first<{ id: number }>();
  return row!.id;
}

type Call = { password: string | null } & Parameters<MailSender>[2];
interface Recorder { send: MailSender; calls: Call[] }
function recorder(): Recorder {
  const calls: Call[] = [];
  return { calls, send: async (_settings, password, mail) => { calls.push({ password, ...mail }); } };
}

test('sends once and marks the included requests', async () => {
  await withDb(async db => {
    await configure(db);
    const id = await addContribution(db, 'Ail');
    const { send, calls } = recorder();
    assert.equal(await runNotifications({ DB: db, PUBLIC_ORIGIN: 'https://cms.example.com' }, NOW, send), 'sent');
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.password, 'pw');
    assert.match(calls[0]!.text, /Ail/);
    assert.ok(calls[0]!.html?.includes('href="https://cms.example.com/?tab=contributions"'));
    assert.ok(calls[0]!.html?.includes('Ail'));
    assert.match(calls[0]!.text, /https:\/\/cms\.example\.com/);
    assert.deepEqual([...await notifiedKeys(db)], [`${id}:name`]);
    const state = await loadNotificationState(db);
    assert.equal(state.lastSentAt, NOW.toISOString());
    assert.equal(state.consecutiveFailures, 0);
    assert.equal(await runNotifications({ DB: db }, new Date(NOW.getTime() + 60_000), send), 'idle');
    assert.equal(calls.length, 1);
  });
});

test('disabled and incomplete settings send nothing', async () => {
  await withDb(async db => {
    const { send, calls } = recorder();
    await addContribution(db, 'Ail');
    assert.equal(await runNotifications({ DB: db }, NOW, send), 'disabled');
    await configure(db, { recipient: '' });
    assert.equal(await runNotifications({ DB: db }, NOW, send), 'incomplete');
    assert.equal(calls.length, 0);
  });
});

test('nothing new, nothing sent', async () => {
  await withDb(async db => {
    await configure(db);
    const { send, calls } = recorder();
    assert.equal(await runNotifications({ DB: db }, NOW, send), 'idle');
    await addContribution(db, 'Ail');
    await markNotified(db, await loadPendingRequests(db), NOW.toISOString());
    assert.equal(await runNotifications({ DB: db }, NOW, send), 'idle');
    assert.equal(calls.length, 0);
  });
});

test('failure keeps requests new and records the error', async () => {
  await withDb(async db => {
    await configure(db);
    await addContribution(db, 'Ail');
    const failing: MailSender = async () => { throw new Error('connection refused'); };
    assert.equal(await runNotifications({ DB: db }, NOW, failing), 'failed');
    assert.equal((await notifiedKeys(db)).size, 0);
    const state = await loadNotificationState(db);
    assert.equal(state.consecutiveFailures, 1);
    assert.equal(state.lastError, 'connection refused');
    assert.equal(state.lastSentAt, null);
    assert.equal(state.dirty, true, 'a failed send retries on a later run');
  });
});

test('password is redacted from stored errors', async () => {
  await withDb(async db => {
    await configure(db, {}, 's3cret');
    await addContribution(db, 'Ail');
    const failing: MailSender = async () => { throw new Error('auth failed for s3cret'); };
    assert.equal(await runNotifications({ DB: db }, NOW, failing), 'failed');
    assert.equal((await loadNotificationState(db)).lastError, 'auth failed for ***');
  });
});

test('overlapping runs send once', async () => {
  await withDb(async db => {
    await configure(db);
    await addContribution(db, 'Ail');
    let calls = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    const slow: MailSender = async () => { calls += 1; await gate; };
    const both = Promise.all([runNotifications({ DB: db }, NOW, slow), runNotifications({ DB: db }, NOW, slow)]);
    release();
    assert.deepEqual((await both).sort(), ['busy', 'sent']);
    assert.equal(calls, 1);
  });
});

test('requests arriving during the send stay new', async () => {
  await withDb(async db => {
    await configure(db);
    await addContribution(db, 'Ail');
    let late = 0;
    const sender: MailSender = async () => { late = await addContribution(db, 'Poire'); };
    assert.equal(await runNotifications({ DB: db }, NOW, sender), 'sent');
    assert.equal((await notifiedKeys(db)).has(`${late}:name`), false);
    assert.equal((await loadNotificationState(db)).dirty, true, 'a request added during the run sets the flag again');
    const { send, calls } = recorder();
    assert.equal(await runNotifications({ DB: db }, new Date(NOW.getTime() + 60_000), send), 'sent');
    assert.match(calls[0]!.text, /Poire/);
  });
});

test('daily rhythm records the local date and a lease is released after failure', async () => {
  await withDb(async db => {
    await configure(db, { rhythm: 'daily', dailyTime: '08:00', timeZone: 'UTC' });
    await addContribution(db, 'Ail');
    const failing: MailSender = async () => { throw new Error('boom'); };
    assert.equal(await runNotifications({ DB: db }, NOW, failing), 'failed');
    const { send } = recorder();
    assert.equal(await runNotifications({ DB: db }, new Date(NOW.getTime() + 1000), send), 'sent');
    assert.equal((await loadNotificationState(db)).lastDailyDate, '2026-12-04');
  });
});

test('markNotified marks a large backlog in one batch', async () => {
  await withDb(async db => {
    for (let index = 0; index < 120; index += 1) await addContribution(db, `Item ${index}`);
    const requests = await loadPendingRequests(db);
    await markNotified(db, requests, NOW.toISOString());
    assert.equal((await notifiedKeys(db)).size, 120);
  });
});

test('a failed mark after a successful send still records the send', async () => {
  await withDb(async db => {
    await configure(db, { rhythm: 'daily', dailyTime: '08:00', timeZone: 'UTC' });
    await addContribution(db, 'Ail');
    const calls: string[] = [];
    // Dropping the table during the send makes the later mark fail.
    const send: MailSender = async (_settings, _password, mail) => { calls.push(mail.subject); await db.prepare('DROP TABLE notification_seen').run(); };
    const logged: string[][] = [];
    const original = console.error;
    console.error = (...args: string[]) => { logged.push(args); };
    try {
      assert.equal(await runNotifications({ DB: db }, NOW, send), 'sent');
    } finally { console.error = original; }
    assert.deepEqual(logged, [['notifications: mark failed']], 'one short line, without the error or the mail text');
    const state = await loadNotificationState(db);
    assert.equal(state.lastSentAt, NOW.toISOString());
    assert.equal(state.lastDailyDate, '2026-12-04');
    assert.equal(calls.length, 1);
  });
});

const STALE_LEASE = "UPDATE notification_state SET lease_token='untouched',lease_until='2000-01-01T00:00:00.000Z' WHERE id=1";

async function lease(db: D1Database): Promise<{ lease_token: string | null; lease_until: string | null }> {
  return (await db.prepare('SELECT lease_token,lease_until FROM notification_state WHERE id=1').first<{ lease_token: string | null; lease_until: string | null }>())!;
}

const untouched = { lease_token: 'untouched', lease_until: '2000-01-01T00:00:00.000Z' };

test('an idle run with nothing changed takes no lease', async () => {
  await withDb(async db => {
    await configure(db);
    await addContribution(db, 'Ail');
    await markNotified(db, await loadPendingRequests(db), NOW.toISOString());
    const { send, calls } = recorder();
    assert.equal(await runNotifications({ DB: db }, NOW, send), 'idle');
    assert.equal((await loadNotificationState(db)).dirty, false);
    await db.prepare(STALE_LEASE).run();
    assert.equal(await runNotifications({ DB: db }, new Date(NOW.getTime() + 60_000), send), 'idle');
    assert.deepEqual(await lease(db), untouched);
    assert.equal(calls.length, 0);
    await addContribution(db, 'Poire');
    assert.equal(await runNotifications({ DB: db }, new Date(NOW.getTime() + 120_000), send), 'sent');
    assert.deepEqual(await lease(db), { lease_token: null, lease_until: null });
    assert.match(calls[0]!.text, /Poire/);
  });
});

test('grouped runs inside the interval take no lease', async () => {
  await withDb(async db => {
    await configure(db, { rhythm: 'grouped', intervalMinutes: 15 });
    await addContribution(db, 'Ail');
    const { send, calls } = recorder();
    assert.equal(await runNotifications({ DB: db }, NOW, send), 'sent');
    await addContribution(db, 'Poire');
    await db.prepare(STALE_LEASE).run();
    assert.equal(await runNotifications({ DB: db }, new Date(NOW.getTime() + 5 * 60_000), send), 'idle');
    assert.deepEqual(await lease(db), untouched);
    assert.equal(calls.length, 1);
  });
});

test('daily runs before the time or after the day’s mail take no lease', async () => {
  await withDb(async db => {
    await configure(db, { rhythm: 'daily', dailyTime: '12:00', timeZone: 'UTC' });
    await addContribution(db, 'Ail');
    await db.prepare(STALE_LEASE).run();
    const { send, calls } = recorder();
    assert.equal(await runNotifications({ DB: db }, NOW, send), 'idle');
    assert.deepEqual(await lease(db), untouched);
    assert.equal(await runNotifications({ DB: db }, new Date('2026-12-04T12:00:00.000Z'), send), 'sent');
    await addContribution(db, 'Poire');
    await db.prepare(STALE_LEASE).run();
    assert.equal(await runNotifications({ DB: db }, new Date('2026-12-04T13:00:00.000Z'), send), 'idle');
    assert.deepEqual(await lease(db), untouched);
    assert.equal(calls.length, 1);
  });
});

test('runs inside the failure backoff take no lease', async () => {
  await withDb(async db => {
    await configure(db);
    await addContribution(db, 'Ail');
    const failing: MailSender = async () => { throw new Error('boom'); };
    for (let attempt = 0; attempt < 3; attempt += 1) assert.equal(await runNotifications({ DB: db }, new Date(NOW.getTime() + attempt * 60_000), failing), 'failed');
    await db.prepare(STALE_LEASE).run();
    const { send, calls } = recorder();
    assert.equal(await runNotifications({ DB: db }, new Date(NOW.getTime() + 5 * 60_000), send), 'idle');
    assert.deepEqual(await lease(db), untouched);
    assert.equal(calls.length, 0);
    assert.equal(await runNotifications({ DB: db }, new Date(NOW.getTime() + 20 * 60_000), send), 'sent');
  });
});

const LEASE_SQL = 'UPDATE notification_state SET lease_token=?1,';

/** Another run finishes between this run's pre-check and its lease: its state write lands in the same statement as the lease. */
function afterConcurrentRun(db: D1Database, stateWrite: string): D1Database {
  return {
    prepare: sql => db.prepare(sql.startsWith(LEASE_SQL) ? sql.replace('SET ', `SET ${stateWrite},`) : sql),
    batch: statements => db.batch(statements),
    exec: query => db.exec(query),
    withSession: constraint => db.withSession(constraint),
    dump: () => db.dump(),
  };
}

test('a run declined by a concurrent send or failure keeps unannounced requests dirty', async () => {
  const scenarios = [
    { rhythm: 'grouped' as const, failures: 0, stateWrite: `last_sent_at='${NOW.toISOString()}'` },
    { rhythm: 'immediate' as const, failures: 2, stateWrite: `consecutive_failures=consecutive_failures+1,last_attempt_at='${NOW.toISOString()}'` },
  ];
  for (const scenario of scenarios) {
    await withDb(async db => {
      await configure(db, { rhythm: scenario.rhythm, intervalMinutes: 15 });
      for (let failure = 0; failure < scenario.failures; failure += 1) await recordFailure(db, NOW.toISOString(), 'boom');
      await addContribution(db, 'Ail');
      const { send, calls } = recorder();
      assert.equal(await runNotifications({ DB: afterConcurrentRun(db, scenario.stateWrite) }, NOW, send), 'idle', scenario.rhythm);
      assert.equal((await loadNotificationState(db)).dirty, true, `${scenario.rhythm}: the unannounced request keeps the flag`);
      assert.equal(calls.length, 0);
      assert.equal(await runNotifications({ DB: db }, new Date(NOW.getTime() + 20 * 60_000), send), 'sent', scenario.rhythm);
      assert.match(calls[0]!.text, /Ail/);
    });
  }
});
