/**
 * The last answer of a settings list for this signed-in session, in memory only: reopening the
 * page shows it at once while a fresh read runs. Cleared on sign-out; never written to storage.
 */
const entries = new Map<string, unknown>();
const MAX_ENTRIES = 40;

export function sessionCacheKey(scope: { serverUrl: string; token: string }, name: string) {
  return `${scope.serverUrl}\n${scope.token}\n${name}`;
}

export function readSessionCache<T>(key: string | undefined): T | undefined {
  // SAFETY: each key names one list read by one caller, which writes and reads it with the same type.
  return key === undefined ? undefined : entries.get(key) as T | undefined;
}

export function writeSessionCache<T>(key: string | undefined, value: T) {
  if (key === undefined) return;
  entries.delete(key);
  entries.set(key, value);
  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}

const clearListeners = new Set<() => void>();

/** Other in-memory session data (such as recipe counts) is cleared with this cache on sign-out. */
export function onSessionCacheClear(listener: () => void) { clearListeners.add(listener); }

export function clearSessionCache() {
  entries.clear();
  clearListeners.forEach(listener => listener());
}
