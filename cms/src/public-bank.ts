import { manifestSchema, type CatalogueManifest } from '../../shared/catalogue-contract/contract';
import { importableManifest } from './upstream-export';

/** Bank layout, read by `importBatch`: the importable manifest and one PNG per published image. */
export const BANK_MANIFEST_KEY = 'catalogue.json';
export const bankImageKey = (hash: string) => `media/${hash}.png`;
/** Copies per run stay far below a cron invocation's limits; the next minute continues. */
export const BANK_COPIES_PER_RUN = 20;
const BANK_DELETES_PER_RUN = 500;

export type BankEnv = { DB: D1Database; IMAGES: R2Bucket; PUBLIC_BANK?: R2Bucket };
export type BankRun = 'disabled' | 'current' | 'pending' | 'published';

/** The manifest a self-hosted CMS may import: the current publication without adopted user photos. */
export async function bankManifest(db: D1Database): Promise<{ revision: number; manifest: CatalogueManifest }> {
  const row = await db.prepare('SELECT s.publication_revision AS revision, n.document FROM catalogue_state s LEFT JOIN snapshots n ON n.id=s.current_snapshot WHERE s.id=1')
    .first<{ revision: number; document: string | null }>();
  const manifest = manifestSchema.parse(JSON.parse(row?.document ?? JSON.stringify({ schemaVersion: 1, revision: 0, publishedAt: '1970-01-01T00:00:00.000Z', entries: [] })));
  const adopted = await db.prepare("SELECT hash FROM contribution_photos WHERE status='adopted'").all<{ hash: string }>();
  return { revision: row?.revision ?? 0, manifest: importableManifest(manifest, new Set(adopted.results.map(item => item.hash))) };
}

/**
 * Mirror the current publication into the public bucket. Images are copied first, a few per run;
 * the manifest is written only once every image it names is there, then images no longer published are removed.
 */
export async function syncPublicBank(env: BankEnv, limit = BANK_COPIES_PER_RUN): Promise<BankRun> {
  const bank = env.PUBLIC_BANK;
  if (!bank) return 'disabled';
  const mirrored = await env.DB.prepare('SELECT publication_revision=bank_revision AS current FROM catalogue_state WHERE id=1').first<{ current: number }>();
  if (mirrored?.current) return 'current';
  const { revision, manifest } = await bankManifest(env.DB);
  const wanted = new Set(manifest.entries.flatMap(entry => entry.image ? [entry.image.hash] : []));
  const present = new Set((await env.DB.prepare('SELECT hash FROM public_bank_objects').all<{ hash: string }>()).results.map(row => row.hash));
  const missing = [...wanted].filter(hash => !present.has(hash));
  const copied = missing.slice(0, limit);
  for (const hash of copied) {
    const source = await env.IMAGES.get(`${hash}.png`);
    // A published image always has its file; if one is gone, the importer reports it unavailable instead of stalling the bank.
    if (source) await bank.put(bankImageKey(hash), source.body, { httpMetadata: { contentType: 'image/png', cacheControl: 'public, max-age=31536000, immutable' } });
  }
  // One statement each: the free plan counts D1 queries per invocation.
  if (copied.length) await env.DB.prepare('INSERT INTO public_bank_objects(hash) SELECT value FROM json_each(?) WHERE true ON CONFLICT(hash) DO NOTHING').bind(JSON.stringify(copied)).run();
  if (missing.length > limit) return 'pending';
  await bank.put(BANK_MANIFEST_KEY, JSON.stringify(manifest), { httpMetadata: { contentType: 'application/json', cacheControl: 'public, max-age=300' } });
  const obsolete = [...present].filter(hash => !wanted.has(hash));
  const removed = obsolete.slice(0, BANK_DELETES_PER_RUN);
  if (removed.length) {
    await bank.delete(removed.map(bankImageKey));
    await env.DB.prepare('DELETE FROM public_bank_objects WHERE hash IN (SELECT value FROM json_each(?))').bind(JSON.stringify(removed)).run();
  }
  if (obsolete.length > removed.length) return 'pending';
  // The revision read above: a publication made meanwhile leaves the bank behind, and the next run catches up.
  await env.DB.prepare('UPDATE catalogue_state SET bank_revision=? WHERE id=1').bind(revision).run();
  return 'published';
}
