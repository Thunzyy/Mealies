import { sha256 } from './images';
import { reserveImage, reserveOperations } from './limits';

export class MediaStoreError extends Error {
  constructor(public reason: 'catalogue-full' | 'quota') { super(reason === 'quota' ? 'Quota quotidien d’envoi atteint.' : 'Limite du catalogue atteinte : 5 Go ou 10 000 images.'); }
}

/** Store an already validated PNG: reserve space and quota, write to R2, then mark it uploaded. */
export async function storeCleanPng(env: { DB: D1Database; IMAGES: R2Bucket }, clean: Uint8Array): Promise<{ hash: string; width: number; height: number }> {
  const view = new DataView(clean.buffer, clean.byteOffset, clean.byteLength);
  const width = view.getUint32(16), height = view.getUint32(20);
  const hash = await sha256(clean);
  if (!await reserveImage(env.DB, hash, width, height, clean.length)) throw new MediaStoreError('catalogue-full');
  if (!await reserveOperations(env.DB, 'write')) throw new MediaStoreError('quota');
  await env.IMAGES.put(`${hash}.png`, clean, { httpMetadata: { contentType: 'image/png' } });
  await env.DB.prepare('UPDATE media SET uploaded=1 WHERE hash=?').bind(hash).run();
  return { hash, width, height };
}

/** Unused images stay this long, so an upload still waiting for its entry to be saved is never lost. */
export const MEDIA_GRACE_MS = 7 * 86_400_000;
// Build the set difference once per sweep. EXCEPT also handles drafts with a null image.
const candidates = `SELECT hash FROM media WHERE created_at<=?
  EXCEPT SELECT json_extract(document,'$.image.hash') FROM entries
  EXCEPT SELECT json_extract(item.value,'$.image.hash') FROM snapshots, json_each(snapshots.document,'$.entries') AS item
  EXCEPT SELECT object_key FROM contribution_photos
  EXCEPT SELECT hash FROM contribution_photos
  LIMIT ?`;

// Recheck each candidate against live references in the DELETE itself.
const unused = `created_at<=?
  AND NOT EXISTS(SELECT 1 FROM entries WHERE json_extract(entries.document,'$.image.hash')=media.hash)
  AND NOT EXISTS(SELECT 1 FROM snapshots, json_each(snapshots.document,'$.entries') AS item WHERE json_extract(item.value,'$.image.hash')=media.hash)
  AND NOT EXISTS(SELECT 1 FROM contribution_photos WHERE contribution_photos.object_key=media.hash OR contribution_photos.hash=media.hash)`;

/**
 * Remove catalogue images that no entry, kept snapshot or proposed photo uses any more, such as an image
 * a generation finished after its entry was deleted. The row goes first, rechecked in the same statement,
 * so an image adopted meanwhile is kept; its file is deleted only once the row is gone.
 */
export async function pruneUnusedMedia(env: { DB: D1Database; IMAGES: R2Bucket }, now = Date.now(), limit = 50): Promise<string[]> {
  const cutoff = new Date(now - MEDIA_GRACE_MS).toISOString();
  const rows = await env.DB.prepare(candidates).bind(cutoff, limit).all<{ hash: string }>();
  if (!rows.results.length) return [];
  const results = await env.DB.batch(rows.results.map(row => env.DB.prepare(`DELETE FROM media WHERE hash=? AND ${unused}`).bind(row.hash, cutoff)));
  const removed = rows.results.filter((_, index) => results[index].meta.changes).map(row => row.hash);
  if (removed.length) await env.IMAGES.delete(removed.map(hash => `${hash}.png`));
  return removed;
}
