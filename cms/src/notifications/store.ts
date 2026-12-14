import { defaultNotificationSettings, notificationSettingsSchema, type NotificationSettings } from './settings';
import type { NotificationState } from './policy';
import type { PendingRequest } from './compose';

const MAX_ERROR_LENGTH = 300;

// One request per pending contribution: a pending photo counts as 'photo', everything else as 'name'.
const REQUEST_KIND = "CASE WHEN p.status='pending' THEN 'photo' ELSE 'name' END";
const REQUEST_FROM = 'FROM contributions c LEFT JOIN contribution_photos p ON p.contribution_id=c.id';

function disabledDefaults(): NotificationSettings {
  return { ...defaultNotificationSettings, enabled: false };
}

export async function loadNotificationSettings(db: D1Database): Promise<{ settings: NotificationSettings; passwordConfigured: boolean; password: string | null }> {
  const row = await db.prepare('SELECT document,smtp_password FROM notification_settings WHERE id=1').first<{ document: string; smtp_password: string | null }>();
  if (row === null) return { settings: { ...defaultNotificationSettings }, passwordConfigured: false, password: null };
  let settings = disabledDefaults();
  try {
    const parsed = notificationSettingsSchema.safeParse(JSON.parse(row.document));
    if (parsed.success) settings = parsed.data;
  } catch {
    // A corrupt document must never crash the scheduled runner: keep the disabled defaults.
  }
  return { settings, passwordConfigured: row.smtp_password !== null && row.smtp_password !== '', password: row.smtp_password };
}

/** `undefined` keeps the stored password, `null` clears it, a string replaces it. */
export async function saveNotificationSettings(db: D1Database, settings: NotificationSettings, password: string | null | undefined): Promise<void> {
  const now = new Date().toISOString();
  await db.batch([
    db.prepare(`INSERT INTO notification_settings(id,document,smtp_password,updated_at) VALUES(1,?1,?2,?3)
      ON CONFLICT(id) DO UPDATE SET document=excluded.document,updated_at=excluded.updated_at,
      smtp_password=CASE WHEN ?4=1 THEN excluded.smtp_password ELSE notification_settings.smtp_password END`)
      .bind(JSON.stringify(settings), password ?? null, now, password === undefined ? 0 : 1),
    db.prepare("INSERT INTO audit(actor,action,entity_id,created_at) VALUES('admin','notification_settings_set','notifications',?)").bind(now),
    // A new rhythm or a repaired server must be evaluated by the next run, even if no request changed.
    db.prepare('UPDATE notification_state SET dirty=1 WHERE id=1'),
  ]);
}

export async function loadPendingRequests(db: D1Database): Promise<PendingRequest[]> {
  const rows = (await db.prepare(`SELECT c.id AS id,${REQUEST_KIND} AS kind,c.kind AS itemKind,c.name AS name,c.language AS language,c.created_at AS createdAt
    ${REQUEST_FROM} WHERE c.status='pending' ORDER BY c.id`).all<{ id: number; kind: 'name' | 'photo'; itemKind: 'food' | 'tool'; name: string; language: string; createdAt: string }>()).results;
  return rows.map(row => ({ contributionId: row.id, kind: row.kind, itemKind: row.itemKind, name: row.name, language: row.language, createdAt: row.createdAt }));
}

export async function pruneNotified(db: D1Database): Promise<void> {
  await db.prepare(`DELETE FROM notification_seen WHERE NOT EXISTS (
    SELECT 1 ${REQUEST_FROM} WHERE c.id=notification_seen.contribution_id AND c.status='pending' AND ${REQUEST_KIND}=notification_seen.kind)`).run();
}

export async function notifiedKeys(db: D1Database): Promise<Set<string>> {
  const rows = (await db.prepare('SELECT contribution_id,kind FROM notification_seen').all<{ contribution_id: number; kind: string }>()).results;
  return new Set(rows.map(row => `${row.contribution_id}:${row.kind}`));
}

export async function markNotified(db: D1Database, requests: readonly PendingRequest[], at: string): Promise<void> {
  if (requests.length === 0) return;
  // A D1 batch counts as one query.
  await db.batch(requests.map(request => db.prepare('INSERT OR IGNORE INTO notification_seen(contribution_id,kind,notified_at) VALUES(?,?,?)').bind(request.contributionId, request.kind, at)));
}

/** Marks every pending request in one statement, with the same kind rule as `loadPendingRequests`. */
export async function markPendingNotified(db: D1Database, at: string): Promise<void> {
  await db.prepare(`INSERT OR IGNORE INTO notification_seen(contribution_id,kind,notified_at) SELECT c.id,${REQUEST_KIND},?1 ${REQUEST_FROM} WHERE c.status='pending'`).bind(at).run();
}

const STATE_COLUMNS = 'last_sent_at,last_daily_date,consecutive_failures,last_attempt_at,last_error,last_error_at,dirty';
type StateRow = { last_sent_at: string | null; last_daily_date: string | null; consecutive_failures: number; last_attempt_at: string | null; last_error: string | null; last_error_at: string | null; dirty: number };
export type StoredNotificationState = NotificationState & { lastError: string | null; lastErrorAt: string | null };

function toState(row: StateRow | null): StoredNotificationState {
  return {
    lastSentAt: row?.last_sent_at ?? null,
    lastDailyDate: row?.last_daily_date ?? null,
    consecutiveFailures: row?.consecutive_failures ?? 0,
    lastAttemptAt: row?.last_attempt_at ?? null,
    lastError: row?.last_error ?? null,
    lastErrorAt: row?.last_error_at ?? null,
    dirty: (row?.dirty ?? 1) !== 0,
  };
}

export async function loadNotificationState(db: D1Database): Promise<StoredNotificationState> {
  return toState(await db.prepare(`SELECT ${STATE_COLUMNS} FROM notification_state WHERE id=1`).first<StateRow>());
}

/** Clears the dirty flag and returns the fresh state in one write. Call it under the lease, before reading requests. */
export async function takeDirty(db: D1Database): Promise<StoredNotificationState> {
  return toState(await db.prepare(`UPDATE notification_state SET dirty=0 WHERE id=1 RETURNING ${STATE_COLUMNS}`).first<StateRow>());
}

export async function acquireLease(db: D1Database, token: string, now: Date, ttlMs: number): Promise<boolean> {
  const result = await db.prepare('UPDATE notification_state SET lease_token=?1,lease_until=?2 WHERE id=1 AND (lease_until IS NULL OR lease_until<?3)')
    .bind(token, new Date(now.getTime() + ttlMs).toISOString(), now.toISOString()).run();
  return result.meta.changes === 1;
}

export async function releaseLease(db: D1Database, token: string): Promise<void> {
  await db.prepare('UPDATE notification_state SET lease_token=NULL,lease_until=NULL WHERE id=1 AND lease_token=?').bind(token).run();
}

export async function recordSuccess(db: D1Database, at: string, localDate: string | null): Promise<void> {
  await db.prepare(`UPDATE notification_state SET last_sent_at=?1,last_daily_date=COALESCE(?2,last_daily_date),consecutive_failures=0,
    last_attempt_at=?1,last_error=NULL,last_error_at=NULL WHERE id=1`).bind(at, localDate).run();
}

export async function markDirty(db: D1Database): Promise<void> {
  await db.prepare('UPDATE notification_state SET dirty=1 WHERE id=1').run();
}

/** Also sets the dirty flag again, so a later run retries once the backoff allows it. */
export async function recordFailure(db: D1Database, at: string, message: string): Promise<void> {
  await db.prepare('UPDATE notification_state SET consecutive_failures=consecutive_failures+1,last_attempt_at=?1,last_error=?2,last_error_at=?1,dirty=1 WHERE id=1')
    .bind(at, message.slice(0, MAX_ERROR_LENGTH)).run();
}
