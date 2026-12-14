import { z } from 'zod';
import { catalogueNameNormalizer, MAX_CONTRIBUTION_BATCH, type CatalogueEntry } from '../../../shared/catalogue-contract/contract';
import { catalogueCoverage } from './toolPhotoCoverage';

export type ContributionItem = { kind: CatalogueEntry['kind']; name: string };
type CatalogueStatus = 'loading' | 'ready' | 'unavailable';
interface LedgerStorage { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> }
type SendBatch = (origin: string, batch: { language: string; items: ContributionItem[] }) => Promise<void>;

// The CMS deduplicates too; this history only avoids resending on every recipe view.
const HISTORY_LIMIT = 5000;
const historySchema = z.array(z.string());
const ledgerKey = (origin: string) => `catalogue:contributed:v1:${origin}`;
const itemKey = (language: string, item: ContributionItem) => `${item.kind}:${language}:${catalogueNameNormalizer(item.kind)(item.name)}`;

/** Names that show no bundled or published image, as CataloguePhoto would display them. */
export function missingCatalogueItems(names: { foods: readonly string[]; tools: readonly string[] }, entries: readonly CatalogueEntry[], status: CatalogueStatus): ContributionItem[] {
  // Before the published catalogue is known, every name would look missing.
  if (status !== 'ready') return [];
  const seen = new Set<string>(); const items: ContributionItem[] = [];
  for (const [kind, list] of [['food', names.foods], ['tool', names.tools]] as const) {
    for (const raw of list) {
      const name = raw.trim();
      if (!name || name.length > 120 || catalogueCoverage(kind, name, entries, status) !== 'missing') continue;
      const key = `${kind}:${catalogueNameNormalizer(kind)(name)}`;
      if (seen.has(key)) continue;
      seen.add(key); items.push({ kind, name });
    }
  }
  return items;
}

export function createAutoContributor(storage: LedgerStorage, send: SendBatch) {
  let queue: Promise<unknown> = Promise.resolve();
  async function history(origin: string): Promise<string[]> {
    // A damaged history only means a harmless resend; the CMS ignores duplicates.
    try { return historySchema.parse(JSON.parse(await storage.getItem(ledgerKey(origin)) ?? '[]')); }
    catch { return []; }
  }
  async function run(origin: string, language: string, items: readonly ContributionItem[]): Promise<'sent' | 'nothing' | 'failed'> {
    const sent = await history(origin); const known = new Set(sent);
    // Already-sent names are skipped first, so a long list advances batch after batch.
    const fresh = items.filter(item => !known.has(itemKey(language, item))).slice(0, MAX_CONTRIBUTION_BATCH);
    if (!fresh.length) return 'nothing';
    try { await send(origin, { language, items: fresh }); } catch { return 'failed'; }
    // Recorded only after the CMS accepted them, so refused names are retried on the next view.
    await storage.setItem(ledgerKey(origin), JSON.stringify([...sent, ...fresh.map(item => itemKey(language, item))].slice(-HISTORY_LIMIT))).catch(() => {});
    return 'sent';
  }
  return {
    /** Serialized, so recipes opened together never send the same name twice. */
    propose(origin: string, language: string, items: readonly ContributionItem[]) {
      const next = queue.then(() => run(origin, language, items));
      queue = next.catch(() => {});
      return next;
    },
  };
}
