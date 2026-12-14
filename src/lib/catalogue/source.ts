import type { AsyncStorageStatic } from '@react-native-async-storage/async-storage';
import { z } from 'zod';
import { catalogueOrigin } from '../../../shared/catalogue-contract/origin';
import { fetchCatalogue } from './client';

export const CATALOGUE_SOURCE_KEY = 'catalogue:source:v1';
export type CatalogueSource = { kind: 'public' } | { kind: 'custom'; origin: string };
const PUBLIC_SOURCE: CatalogueSource = { kind: 'public' };

/** Accepts a typed address with or without scheme; only a bare origin is valid. */
export function normalizeCustomOrigin(input: string, development = false): string | null {
  const text = input.trim();
  if (!text) return null;
  return catalogueOrigin(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`, development);
}

const sourceSchema = z.union([
  z.object({ kind: z.literal('public') }),
  z.object({ kind: z.literal('custom'), origin: z.string() }),
]);

export async function loadCatalogueSource(storage: Pick<AsyncStorageStatic, 'getItem'>, development = false): Promise<CatalogueSource> {
  try {
    const raw = await storage.getItem(CATALOGUE_SOURCE_KEY);
    if (!raw) return PUBLIC_SOURCE;
    const parsed = sourceSchema.parse(JSON.parse(raw));
    if (parsed.kind === 'public') return PUBLIC_SOURCE;
    // A stored origin must still be a bare https origin (or a dev-host one in development builds).
    const origin = catalogueOrigin(parsed.origin, development);
    return origin ? { kind: 'custom', origin } : PUBLIC_SOURCE;
  } catch { return PUBLIC_SOURCE; }
}

export async function saveCatalogueSource(storage: Pick<AsyncStorageStatic, 'setItem'>, source: CatalogueSource): Promise<void> {
  await storage.setItem(CATALOGUE_SOURCE_KEY, JSON.stringify(source));
}

export function sourceOrigin(source: CatalogueSource, publicOrigin: string | null): string | null {
  return source.kind === 'custom' ? source.origin : publicOrigin;
}

/** Validates a CMS by fetching its published catalogue; throws on any failure. */
export async function probeCatalogue(origin: string, signal: AbortSignal): Promise<{ entries: number }> {
  const manifest = await fetchCatalogue(origin, null, signal);
  return { entries: manifest?.entries.length ?? 0 };
}

export function entriesFor<T>(origin: string | null, loaded: { origin: string; entries: readonly T[] } | null): readonly T[] {
  return origin && loaded && loaded.origin === origin ? loaded.entries : [];
}
