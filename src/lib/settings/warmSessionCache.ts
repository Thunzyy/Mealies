import { readSessionCache, sessionCacheKey, writeSessionCache } from '../sessionCache';

/** A page's list or settings record, cached exactly as its page reads it. */
export type WarmedPage = object;
export interface WarmStep { name: string; load: () => Promise<WarmedPage> }
interface WarmScope { serverUrl: string; token: string; isCurrent: () => boolean }

/**
 * Reads settings pages ahead, one request at a time, into the session cache, so opening one
 * shows its list at once. A page already known (or opened meanwhile) is never overwritten, and a
 * failed read is left to the page itself.
 */
export async function warmSessionCache(scope: WarmScope, steps: readonly WarmStep[]) {
  for (const step of steps) {
    if (!scope.isCurrent()) return;
    const key = sessionCacheKey(scope, step.name);
    if (readSessionCache(key) !== undefined) continue;
    try {
      const value = await step.load();
      if (scope.isCurrent() && readSessionCache(key) === undefined) writeSessionCache(key, value);
    } catch {
      // The page reads it again when opened.
    }
  }
}
