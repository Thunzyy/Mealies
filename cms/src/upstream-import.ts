import { catalogueNameNormalizer, entrySchema, manifestSchema, type CatalogueEntry } from '../../shared/catalogue-contract/contract';
import { EntryWriteError, saveEntry } from './entries';
import { MediaStoreError, storeCleanPng } from './media-store';
import { MAX_IMAGE_BYTES, validateUploadedPng } from './upload';
import { BANK_MANIFEST_KEY } from './public-bank';

// Five images per call keeps a paced run (one call every 30 s) within the bank's 10 media requests per minute.
export const IMPORT_BATCH = 5;
// Same ceiling as the app applies to a published catalogue.
export const MAX_MANIFEST_BYTES = 8_000_000;
export type ImportReport = { imported: string[]; present: number; skipped: { id: string; reason: 'conflict' | 'invalid-image' | 'unavailable' }[]; next: string | null; stopped: null | 'rate-limited' | 'quota' | 'catalogue-full' };
export class UpstreamUnavailableError extends Error {}

const names = (entry: CatalogueEntry) => {
  const normalize = catalogueNameNormalizer(entry.kind);
  return Object.values(entry.translations).flatMap(t => [t.label, ...t.aliases]).map(normalize);
};

type Selection = { batch: CatalogueEntry[]; present: number; conflicts: string[]; next: string | null };

export function selectMissing(upstream: readonly CatalogueEntry[], local: readonly CatalogueEntry[], after: string | null, limit: number) {
  const ids = new Set(local.map(entry => entry.id));
  const taken = { food: new Set<string>(), tool: new Set<string>() };
  for (const entry of local) for (const name of names(entry)) taken[entry.kind].add(name);
  const result: Selection = { batch: [], present: 0, conflicts: [], next: null };
  for (const entry of [...upstream].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
    if (after !== null && entry.id <= after) continue;
    if (ids.has(entry.id)) result.present++;
    else if (names(entry).some(name => taken[entry.kind].has(name))) result.conflicts.push(entry.id);
    else {
      result.batch.push(entry);
      if (result.batch.length >= limit) { result.next = entry.id; break; }
    }
  }
  return result;
}

const headers = { 'X-Mealie-Import': '1' };
// Workers reject redirect 'error'. With 'manual' a redirect comes back as a non-ok response, so no request leaves the chosen origin.

async function readCapped(response: Response, limit: number): Promise<Uint8Array | null> {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = []; let length = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    length += part.value.length;
    if (length > limit) { await reader.cancel(); return null; }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}

export async function importBatch(env: { DB: D1Database; IMAGES: R2Bucket }, origin: string, after: string | null, fetcher: typeof fetch = fetch): Promise<ImportReport> {
  let upstream: CatalogueEntry[];
  try {
    // A public bank bucket serves a static catalogue.json; a CMS answers on its importable route.
    let response = await fetcher(`${origin}/${BANK_MANIFEST_KEY}`, { headers, redirect: 'manual' });
    if (!response.ok || !response.headers.get('content-type')?.includes('json')) response = await fetcher(`${origin}/api/catalogue?importable=1`, { headers, redirect: 'manual' });
    // A throttled bank is a pause, not a failure: the caller resumes from the same cursor later.
    if (response.status === 429) return { imported: [], present: 0, skipped: [], next: after, stopped: 'rate-limited' };
    if (!response.ok) throw new UpstreamUnavailableError();
    const bytes = await readCapped(response, MAX_MANIFEST_BYTES);
    if (!bytes) throw new UpstreamUnavailableError();
    upstream = manifestSchema.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))).entries;
  } catch { throw new UpstreamUnavailableError(); }
  const rows = await env.DB.prepare('SELECT document FROM entries').all<{ document: string }>();
  const local = rows.results.map(row => entrySchema.parse(JSON.parse(row.document)));
  const { batch, present, conflicts } = selectMissing(upstream, local, after, IMPORT_BATCH);
  const sorted = upstream.map(entry => entry.id).sort();
  const report: ImportReport = { imported: [], present, skipped: [], next: null, stopped: null };
  const lastWalked = batch.length >= IMPORT_BATCH ? batch[batch.length - 1].id : null;
  for (const entry of batch) {
    const stop = (reason: NonNullable<ImportReport['stopped']>) => {
      // Resume at the failed entry: the cursor is the id walked just before it.
      const previous = sorted[sorted.indexOf(entry.id) - 1];
      report.stopped = reason; report.next = previous !== undefined && (after === null || previous > after) ? previous : after;
    };
    let image = entry.image;
    if (!image) { report.skipped.push({ id: entry.id, reason: 'invalid-image' }); continue; }
    let bytes: Uint8Array | null;
    try {
      const media = await fetcher(`${origin}/media/${image.hash}.png`, { headers, redirect: 'manual' });
      if (media.status === 429) { stop('rate-limited'); break; }
      if (!media.ok) { report.skipped.push({ id: entry.id, reason: 'unavailable' }); continue; }
      bytes = await readCapped(media, MAX_IMAGE_BYTES);
    } catch { report.skipped.push({ id: entry.id, reason: 'unavailable' }); continue; }
    let clean: Uint8Array;
    try {
      if (!bytes) throw new Error('too large');
      clean = await validateUploadedPng(bytes);
    } catch { report.skipped.push({ id: entry.id, reason: 'invalid-image' }); continue; }
    try { image = { ...image, hash: (await storeCleanPng(env, clean)).hash }; }
    catch (error) { if (error instanceof MediaStoreError) { stop(error.reason); break; } throw error; }
    try {
      await saveEntry(env.DB, { entry: { ...entry, status: 'ready', image }, expectedRevision: 0 }, 'admin');
      report.imported.push(entry.id);
    } catch (error) {
      if (error instanceof EntryWriteError) report.skipped.push({ id: entry.id, reason: 'conflict' }); else throw error;
    }
  }
  const conflictItems = (ids: string[]): ImportReport['skipped'] => ids.map(id => ({ id, reason: 'conflict' }));
  if (!report.stopped) { report.next = lastWalked; report.skipped = [...conflictItems(conflicts), ...report.skipped]; }
  else {
    // Only entries walked before the failed one count; the rest are walked again on resume.
    const walked = selectMissing(upstream.filter(entry => report.next !== null && entry.id <= report.next), local, after, Infinity);
    report.present = walked.present;
    report.skipped = [...conflictItems(walked.conflicts), ...report.skipped];
  }
  return report;
}
