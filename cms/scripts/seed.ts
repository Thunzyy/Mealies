import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { photoAliases } from '../../shared/catalogue-contract/photoCatalogue';
import { entrySchema, type CatalogueEntry } from '../../shared/catalogue-contract/contract';
import { cleanCataloguePng } from '../src/images';

const endpoint = process.env.CATALOGUE_SEED_ORIGIN ?? 'http://127.0.0.1:8787';
const url = new URL(endpoint);
if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1') throw new Error('HTTPS required');
const secretsFile = process.env.CATALOGUE_SEED_SECRETS ?? '.dev.vars';
const rawSecrets = readFileSync(secretsFile, 'utf8');
const secrets = z.object({ ADMIN_TOKEN: z.string().min(32) }).parse(rawSecrets.trim().startsWith('{') ? JSON.parse(rawSecrets) : Object.fromEntries(rawSecrets.trim().split(/\r?\n/).map(line => line.split('='))));
const credits = z.array(z.object({ id: z.string(), file: z.string(), kind: z.enum(['food', 'tool']), labelFr: z.string(), labelEn: z.string(), source: z.string(), author: z.string(), license: z.string(), origin: z.string() })).parse(JSON.parse(readFileSync('../assets/catalogue/credits.json', 'utf8')));
const german = new Map([['flour', 'Mehl'], ['egg', 'Ei'], ['milk', 'Milch'], ['sugar', 'Zucker'], ['salt', 'Salz'], ['lemon', 'Zitrone'], ['oil', 'Öl']]);
async function api(path: string, method: string = 'GET', payload?: string | Uint8Array) {
  const result = await fetch(`${url.origin}${path}`, { method, headers: { Authorization: `Bearer ${secrets.ADMIN_TOKEN}`, 'Content-Type': payload instanceof Uint8Array ? 'image/png' : 'application/json' }, body: payload instanceof Uint8Array ? new Uint8Array(payload) : payload, signal: AbortSignal.timeout(30_000) });
  if (!result.ok) {
    const detail = result.headers.get('content-type')?.includes('application/json') ? z.object({ error: z.string() }).safeParse(await result.json()) : null;
    throw new Error(`${path}: HTTP ${result.status}${detail?.success ? ` ${detail.data.error}` : ''}`);
  }
  return result.json();
}
const existing = z.object({ entries: z.array(z.object({ entry: entrySchema })) }).parse(await api('/api/admin/entries'));
const existingIds = new Set(existing.entries.map(item => item.entry.id));
let imported = 0;
for (const credit of credits) {
  if (existingIds.has(credit.id) && !process.argv.includes('--refresh-images')) continue;
  const aliases = Object.entries(photoAliases[credit.kind]).find(([id]) => id === credit.id)?.[1];
  if (!aliases) throw new Error(`No approved aliases: ${credit.id}`);
  const image = z.object({ hash: z.string() }).parse(await api('/api/admin/images', 'POST', new Uint8Array(cleanCataloguePng(readFileSync(`../assets/catalogue/${credit.file}`)))));
  if (existingIds.has(credit.id)) continue; // Never overwrite an administrator's edits.
  const translations: CatalogueEntry['translations'] = {
    fr: { label: credit.labelFr, aliases: [] },
    en: { label: credit.labelEn, aliases: [] },
    // Historical aliases were not language-tagged. Preserve them without inventing their language.
    und: { label: aliases[0], aliases: aliases.slice(1) },
  };
  const germanLabel = german.get(credit.id);
  if (germanLabel) translations.de = { label: germanLabel, aliases: [] };
  const entry = entrySchema.parse({ id: credit.id, kind: credit.kind, translations, status: 'ready', image: { hash: image.hash, provenance: credit.origin === 'generated' ? 'ai' : 'photo', source: [credit.author, credit.source].filter(Boolean).join(' · '), license: credit.license } });
  await api(`/api/admin/entries/${entry.id}`, 'PUT', JSON.stringify({ expectedRevision: 0, entry }));
  imported++;
}
const publish = process.argv.includes('--publish');
if (publish) {
  const listing = z.object({ state: z.object({ draft_revision: z.number(), publication_revision: z.number() }) }).parse(await api('/api/admin/entries'));
  await api('/api/admin/publish', 'POST', JSON.stringify({ draftRevision: listing.state.draft_revision, publicationRevision: listing.state.publication_revision }));
}
console.log(JSON.stringify({ imported, existing: existingIds.size, published: publish }));
