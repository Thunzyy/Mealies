import { entrySchema, type CatalogueEntry } from '../../shared/catalogue-contract/contract';

// Re-parsing fixes the object key order to the schema's; translations are a record, so sort its languages too.
function canonical(entries: readonly CatalogueEntry[]): string {
  return JSON.stringify(entries
    .map(entry => entrySchema.parse(entry))
    .map(entry => ({ ...entry, translations: Object.fromEntries(Object.entries(entry.translations).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) }))
    .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * What the public catalogue should contain: every ready entry, and for an entry that went back to draft
 * (a regenerated image awaiting review) the version already published, until the admin saves it again.
 * Deleted entries are absent from `entries`, so they leave the catalogue.
 */
export function publicationEntries(entries: readonly CatalogueEntry[], published: readonly CatalogueEntry[] | null): CatalogueEntry[] {
  const previous = new Map((published ?? []).map(entry => [entry.id, entry]));
  return entries.flatMap(entry => entry.status === 'ready' ? [entry] : entry.status === 'draft' && previous.has(entry.id) ? [previous.get(entry.id)!] : []);
}

/** True when publishing now would change the public catalogue. */
export function hasUnpublishedChanges(entries: readonly CatalogueEntry[], published: readonly CatalogueEntry[] | null): boolean {
  const next = publicationEntries(entries, published);
  if (published === null) return next.length > 0;
  return canonical(next) !== canonical(published);
}
