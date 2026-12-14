import { z } from 'zod';
import { shoppingPreferenceKey, type ShoppingPreferenceStorage } from './shoppingPreference';
import type { ShoppingProduct } from './shoppingProducts';

const usageSchema = z.array(z.object({
  name: z.string().trim().min(1).max(500),
  count: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  lastUsed: z.number().finite().nonnegative(),
})).max(500);
export type ShoppingProductUsage = z.infer<typeof usageSchema>;

/** Exact labels only: photo aliases and translations are not product identities. */
export const shoppingProductNameKey = (name: string) => name.trim().normalize('NFC').toLowerCase();
export function shoppingProductUsageKey(serverUrl: string, accountId: string): string | null {
  const scope = shoppingPreferenceKey(serverUrl, accountId);
  return scope ? scope.replace('shopping_default.v1:', 'shopping_product_usage.v1:') : null;
}
function decodeUsage(value: string | null): ShoppingProductUsage {
  if (!value) return [];
  try {
    const parsed = usageSchema.safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : [];
  } catch { return []; }
}

/** Serialize updates across lists so overlapping confirmed additions are not lost. */
export function createShoppingProductUsageStore(storage: ShoppingPreferenceStorage) {
  const writes = new Map<string, Promise<void>>();
  return {
    async read(key: string | null): Promise<ShoppingProductUsage> {
      if (!key) return [];
      await writes.get(key)?.catch(() => undefined);
      return decodeUsage(await storage.getItem(key));
    },
    record(key: string | null, name: string, now = Date.now()): Promise<void> {
      const label = name.trim();
      if (!key || !label || label.length > 500) return Promise.resolve();
      const pending = (writes.get(key) ?? Promise.resolve()).catch(() => undefined).then(async () => {
        const entries = decodeUsage(await storage.getItem(key));
        const identity = shoppingProductNameKey(label);
        const previous = entries.find(entry => shoppingProductNameKey(entry.name) === identity);
        const next = entries.filter(entry => shoppingProductNameKey(entry.name) !== identity);
        next.push({ name: label, count: Math.min(Number.MAX_SAFE_INTEGER, (previous?.count ?? 0) + 1), lastUsed: now });
        next.sort((a, b) => b.count - a.count || b.lastUsed - a.lastUsed);
        await storage.setItem(key, JSON.stringify(next.slice(0, 500)));
      });
      writes.set(key, pending);
      const cleanup = () => { if (writes.get(key) === pending) writes.delete(key); };
      void pending.then(cleanup, cleanup);
      return pending;
    },
  };
}

export function rankShoppingProducts(products: readonly ShoppingProduct[], usage: ShoppingProductUsage, language: string): ShoppingProduct[] {
  const counts = new Map(usage.map(entry => [shoppingProductNameKey(entry.name), entry]));
  const options = new Map<string, ShoppingProduct>();
  for (const product of products) {
    const key = shoppingProductNameKey(product.name);
    const previous = options.get(key);
    // This selector submits a label, not a food ID. Collapse identical labels only.
    if (!previous) options.set(key, product);
    else options.set(key, {
      ...(product.category === 'mealie' ? product : previous),
      aliases: [...new Set([...previous.aliases, ...product.aliases])],
      // Exact duplicate labels remain visible in both their curated aisle and Mealie.
      categories: [...new Set([previous.category, ...previous.categories ?? [], product.category, ...product.categories ?? []])],
    });
  }
  for (const entry of usage) {
    const key = shoppingProductNameKey(entry.name);
    if (!options.has(key)) options.set(key, { id: `history:${key}`, name: entry.name, aliases: [entry.name], category: 'all', kind: 'food' });
  }
  return [...options.values()].sort((a, b) => {
    const left = counts.get(shoppingProductNameKey(a.name));
    const right = counts.get(shoppingProductNameKey(b.name));
    return (right?.count ?? 0) - (left?.count ?? 0)
      || (right?.lastUsed ?? 0) - (left?.lastUsed ?? 0)
      || a.name.localeCompare(b.name, language);
  });
}
