import { catalogueConflicts, contributionBatchSchema, contributionSchema, manifestSchema, type CatalogueManifest } from '../../../shared/catalogue-contract/contract';
import { z } from 'zod';
import { catalogueOrigin } from '../../../shared/catalogue-contract/origin';

/** The public catalogue Worker; EXPO_PUBLIC_CATALOGUE_URL may override it, an empty value disables the service. */
export const DEFAULT_CATALOGUE_ORIGIN = 'https://mealie-cms.pgnrd.fr';

// eslint-disable-next-line anti-slop/no-unknown-parameters -- Boundary parser validates untrusted network and persisted JSON immediately.
export function parsePublishedCatalogue(value: unknown): CatalogueManifest {
  const manifest = manifestSchema.parse(value);
  if (manifest.entries.some(entry => entry.status !== 'ready' || !entry.image)
    || new Set(manifest.entries.map(entry => entry.id)).size !== manifest.entries.length
    || catalogueConflicts(manifest.entries).length) throw new Error('Invalid published catalogue');
  return manifest;
}

export async function fetchCatalogue(origin: string, current: CatalogueManifest | null, signal: AbortSignal): Promise<CatalogueManifest | null> {
  const result = await fetch(`${origin}/api/catalogue`, {
    headers: current ? { 'If-None-Match': `"catalogue-${current.revision}"` } : {},
    credentials: 'omit', signal, redirect: 'error',
  });
  if (result.status === 304) return current;
  if (!result.ok || Number(result.headers.get('Content-Length')) > 8_000_000) throw new Error('Catalogue unavailable');
  const text = await result.text();
  if (text.length > 8_000_000) throw new Error('Catalogue too large');
  const next = parsePublishedCatalogue(JSON.parse(text));
  if (current && next.revision < current.revision) throw new Error('Outdated catalogue');
  return next;
}

// eslint-disable-next-line anti-slop/no-unknown-parameters -- Boundary parser rejects extra fields before any contribution leaves the device.
export async function contributeCatalogueItem(origin: string, input: unknown, signal: AbortSignal): Promise<void> {
  const contribution = contributionSchema.parse(input);
  const result = await fetch(`${origin}/api/contributions`, {
    method: 'POST', credentials: 'omit', redirect: 'error', signal,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(contribution),
  });
  await checkContributionReceipt(result);
}

// eslint-disable-next-line anti-slop/no-unknown-parameters -- Boundary parser rejects extra fields before any contribution leaves the device.
export async function contributeCatalogueBatch(origin: string, input: unknown, signal: AbortSignal): Promise<void> {
  const batch = contributionBatchSchema.parse(input);
  const result = await fetch(`${origin}/api/contributions`, {
    method: 'POST', credentials: 'omit', redirect: 'error', signal,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(batch),
  });
  await checkContributionReceipt(result);
}

async function checkContributionReceipt(result: Pick<Response, 'status' | 'json'>) {
  if (result.status === 429) throw new Error('rate-limit');
  if (result.status === 413 || result.status === 415) throw new Error('invalid-photo');
  if (result.status === 409) {
    const conflict = z.object({ code: z.enum(['already_illustrated', 'photo_pending', 'request_closed', 'upload_in_progress']) })
      .safeParse(await result.json().catch(() => null));
    if (conflict.success) throw new Error(conflict.data.code.replace(/_/g, '-'));
  }
  if (result.status !== 202 || !z.object({ accepted: z.literal(true) }).safeParse(await result.json().catch(() => null)).success) {
    throw new Error('contribution-unavailable');
  }
}

export async function contributeToolPhoto(origin: string, input: { name: string; language: string; photoUri: string }, signal: AbortSignal) {
  const item = contributionSchema.parse({ kind: 'tool', name: input.name, language: input.language, consent: true });
  if (catalogueOrigin(origin, true) !== origin) throw new Error('Invalid catalogue origin');
  // The ordinary manifest and name-only request never need a native image decoder.
  const { uploadContributionPhoto } = await import('./contributionPhoto');
  const result = await uploadContributionPhoto(origin, item.name, item.language, input.photoUri, signal);
  await checkContributionReceipt(result);
}
