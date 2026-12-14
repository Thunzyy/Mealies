import { z } from 'zod';

export const languageSchema = z.string().regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/);
export const catalogueKind = z.enum(['food', 'tool']);
const nameSchema = z.string().trim().min(1).max(120).refine(value => ![...value].some(character => character.charCodeAt(0) < 32 || character === '<' || character === '>'), 'Invalid name');
export const translationSchema = z.object({
  label: nameSchema,
  aliases: z.array(nameSchema).max(40),
}).strict();
export const entrySchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]{1,79}$/),
  kind: catalogueKind,
  translations: z.record(languageSchema, translationSchema).refine(value => Object.keys(value).length > 0 && Object.keys(value).length <= 30, 'One to thirty languages required'),
  image: z.object({
    hash: z.string().regex(/^[a-f0-9]{64}$/),
    provenance: z.enum(['photo', 'ai', 'illustration']),
    source: z.string().trim().min(1).max(500),
    license: z.string().trim().min(1).max(200),
  }).strict().nullable(),
  status: z.enum(['draft', 'ready', 'archived']),
}).strict();
export type CatalogueEntry = z.infer<typeof entrySchema>;
export const manifestSchema = z.object({
  schemaVersion: z.literal(1),
  revision: z.number().int().nonnegative(),
  publishedAt: z.string().datetime(),
  entries: z.array(entrySchema).max(20000),
}).strict();
export type CatalogueManifest = z.infer<typeof manifestSchema>;
export const contributionSchema = z.object({
  name: nameSchema, language: languageSchema, consent: z.literal(true), kind: catalogueKind.optional(),
}).strict();
/** A recipe's missing items in one request, so a whole recipe fits the per-minute limit. */
export const MAX_CONTRIBUTION_BATCH = 40;
export const contributionBatchSchema = z.object({
  items: z.array(z.object({ name: nameSchema, kind: catalogueKind }).strict()).min(1).max(MAX_CONTRIBUTION_BATCH),
  language: languageSchema, consent: z.literal(true),
}).strict();

export function normalizeCatalogueName(name: string): string {
  return name.normalize('NFKC').toLocaleLowerCase('en').replace(/œ/g, 'oe')
    .replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
}

/** Match user-entered utensil names while preserving their original spelling for display. */
export function normalizeToolName(name: string): string {
  const base = normalizeCatalogueName(name);
  return base.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[-‐‑‒–—]+/g, ' ').replace(/\s+/g, ' ').trim() || base;
}

export function catalogueNameNormalizer(kind: CatalogueEntry['kind']) {
  return kind === 'tool' ? normalizeToolName : normalizeCatalogueName;
}

/** All languages are searched; ambiguous names never choose an arbitrary image. */
export function resolveCatalogueEntry(entries: readonly CatalogueEntry[], kind: CatalogueEntry['kind'], name: string): CatalogueEntry | undefined {
  const normalize = catalogueNameNormalizer(kind);
  const normalized = normalize(name);
  const matches = entries.filter(entry => entry.kind === kind && entry.status === 'ready'
    && Object.values(entry.translations).some(translation => [translation.label, ...translation.aliases]
      .some(alias => normalize(alias) === normalized)));
  return matches.length === 1 ? matches[0] : undefined;
}

export function catalogueConflicts(entries: readonly CatalogueEntry[], mode: 'read' | 'publish' = 'read'): string[] {
  const owners = new Map<string, string>();
  const conflicts = new Set<string>();
  for (const entry of entries.filter(item => item.status === 'ready')) {
    // A published v1 manifest can predate the more tolerant utensil lookup.
    const normalize = mode === 'publish' ? catalogueNameNormalizer(entry.kind) : normalizeCatalogueName;
    for (const translation of Object.values(entry.translations)) {
      for (const alias of [translation.label, ...translation.aliases]) {
        const key = `${entry.kind}:${normalize(alias)}`;
        const previous = owners.get(key);
        if (previous && previous !== entry.id) conflicts.add(`${alias}: ${previous}, ${entry.id}`);
        owners.set(key, entry.id);
      }
    }
  }
  return [...conflicts];
}
