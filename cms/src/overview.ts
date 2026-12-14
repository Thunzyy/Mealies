import { entrySchema, manifestSchema, type CatalogueEntry } from '../../shared/catalogue-contract/contract';
import { getSettings } from './generation';
import { apiEngine, type Runner } from './execution';
import { providerKey, type ApiProvider } from './providers';
import { loadNotificationSettings, loadNotificationState } from './notifications/store';
import { hasUnpublishedChanges } from './publication-state';

const DAY_MS = 86_400_000;
const WINDOW_DAYS = 30;
// Same threshold as the relay check in batches.ts.
const RELAY_STALE_MS = 75_000;
// The CMS touches its presence from a cron step, so it is seen less often.
const CMS_STALE_MS = 180_000;

export type TaskStatus = { runner: Runner; state: 'online' | 'offline' | 'missingKey'; lastSeen: string | null; automatic: boolean };

export type Overview = {
  todo: { pendingContributions: number; photosToReview: number; entriesWithoutImage: number; unpublishedChanges: boolean; mailFailing: boolean };
  /** Where each task runs and whether that place is working. */
  execution: { analysis: TaskStatus; image: TaskStatus };
  catalogue: { published: number; drafts: number; withoutImage: number; resolved30d: number; generationsToday: number; analysesToday: number };
  activity: { day: string; received: number }[];
};

// pendingPhoto: the contribution has a photo awaiting review, already counted in todo.photosToReview.
type ContributionRow = { status: string; created_at: string; resolved_at: string | null; pendingPhoto?: boolean };

export type OverviewInput = {
  entries: readonly CatalogueEntry[];
  published: readonly CatalogueEntry[] | null;
  contributions: readonly ContributionRow[];
  pendingPhotos: number;
  generationsToday: number;
  analysesToday: number;
  settings: { automaticGeneration: boolean; analysisRunner: Runner; imageRunner: Runner; analysisProvider: string; imageProvider: string };
  /** last_seen per executor role. */
  executorSeen: Partial<Record<Runner, string | null>>;
  /** Whether an API key is stored, per provider. */
  apiKeys: Partial<Record<ApiProvider, boolean>>;
  mail: { enabled: boolean; lastSentAt: string | null; lastErrorAt: string | null };
  now: Date;
};

const utcDay = (date: Date) => date.toISOString().slice(0, 10);

export function buildOverview(input: OverviewInput): Overview {
  const { entries, contributions, settings, mail, now } = input;
  const count = (status: CatalogueEntry['status']) => entries.filter(entry => entry.status === status).length;
  const withoutImage = entries.filter(entry => entry.image === null).length;

  const since = now.getTime() - WINDOW_DAYS * DAY_MS;
  const resolved30d = contributions.filter(item => item.resolved_at !== null && Date.parse(item.resolved_at) >= since).length;
  const received = new Map<string, number>();
  for (const item of contributions) received.set(item.created_at.slice(0, 10), (received.get(item.created_at.slice(0, 10)) ?? 0) + 1);
  const activity = Array.from({ length: WINDOW_DAYS }, (_, index) => {
    const day = utcDay(new Date(now.getTime() - (WINDOW_DAYS - 1 - index) * DAY_MS));
    return { day, received: received.get(day) ?? 0 };
  });

  const status = (runner: Runner, engine: string): TaskStatus => {
    const seen = input.executorSeen[runner] ?? null;
    const time = seen === null ? Number.NaN : Date.parse(seen);
    const valid = !Number.isNaN(time);
    const fresh = valid && now.getTime() - time < (runner === 'cms' ? CMS_STALE_MS : RELAY_STALE_MS);
    const missingKey = runner === 'cms' && apiEngine(engine) && !input.apiKeys[engine];
    return { runner, state: missingKey ? 'missingKey' : fresh ? 'online' : 'offline', lastSeen: valid ? seen : null, automatic: settings.automaticGeneration };
  };
  const mailFailing = mail.enabled && mail.lastErrorAt !== null && (mail.lastSentAt === null || mail.lastErrorAt > mail.lastSentAt);

  return {
    todo: {
      pendingContributions: contributions.filter(item => item.status === 'pending' && !item.pendingPhoto).length,
      photosToReview: input.pendingPhotos,
      entriesWithoutImage: withoutImage,
      unpublishedChanges: hasUnpublishedChanges(entries, input.published),
      mailFailing,
    },
    catalogue: {
      published: count('ready'), drafts: count('draft'), withoutImage, resolved30d,
      generationsToday: input.generationsToday, analysesToday: input.analysesToday,
    },
    activity,
    execution: { analysis: status(settings.analysisRunner, settings.analysisProvider), image: status(settings.imageRunner, settings.imageProvider) },
  };
}

async function countOf(db: D1Database, sql: string, ...values: unknown[]): Promise<number> {
  return (await db.prepare(sql).bind(...values).first<{ count: number }>())?.count ?? 0;
}

export async function readOverview(env: { DB: D1Database }, now = new Date()): Promise<Overview> {
  const db = env.DB;
  const today = utcDay(now);
  const windowStart = new Date(now.getTime() - WINDOW_DAYS * DAY_MS).toISOString();
  const [rows, current, contributions, pendingPhotos, generationsToday, analysesToday, { settings }, mailSettings, mailState] = await Promise.all([
    db.prepare('SELECT document FROM entries ORDER BY id').all<{ document: string }>(),
    db.prepare('SELECT current_snapshot FROM catalogue_state WHERE id=1').first<{ current_snapshot: string | null }>(),
    db.prepare("SELECT c.status,c.created_at,c.resolved_at,p.contribution_id IS NOT NULL AS pending_photo FROM contributions c LEFT JOIN contribution_photos p ON p.contribution_id=c.id AND p.status='pending' WHERE c.status='pending' OR c.created_at>=?1 OR c.resolved_at>=?1").bind(windowStart).all<ContributionRow & { pending_photo: number }>(),
    countOf(db, "SELECT COUNT(*) AS count FROM contribution_photos WHERE status='pending'"),
    countOf(db, 'SELECT COUNT(*) AS count FROM generation_jobs WHERE created_at>=?', today),
    countOf(db, 'SELECT COUNT(*) AS count FROM contribution_analysis_runs WHERE started_at>=?', today),
    getSettings(db),
    loadNotificationSettings(db),
    loadNotificationState(db),
  ]);
  const seen = await db.prepare('SELECT role,last_seen FROM executors').all<{ role: Runner; last_seen: string }>();
  const executorSeen: Partial<Record<Runner, string>> = {};
  for (const row of seen.results) executorSeen[row.role] = row.last_seen;
  const apiKeys: Partial<Record<ApiProvider, boolean>> = {};
  for (const provider of new Set([settings.analysisProvider, settings.imageProvider])) if (apiEngine(provider)) apiKeys[provider] = (await providerKey(db, provider)) !== null;
  const snapshot = current?.current_snapshot
    ? await db.prepare('SELECT document FROM snapshots WHERE id=?').bind(current.current_snapshot).first<{ document: string }>() : null;
  return buildOverview({
    entries: rows.results.map(row => entrySchema.parse(JSON.parse(row.document))),
    published: snapshot ? manifestSchema.parse(JSON.parse(snapshot.document)).entries : null,
    contributions: contributions.results.map(row => ({ status: row.status, created_at: row.created_at, resolved_at: row.resolved_at, pendingPhoto: row.pending_photo === 1 })), pendingPhotos, generationsToday, analysesToday, settings,
    executorSeen, apiKeys,
    mail: { enabled: mailSettings.settings.enabled, lastSentAt: mailState.lastSentAt, lastErrorAt: mailState.lastErrorAt },
    now,
  });
}
