export interface ShoppingPreferenceStorage {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
}

/** Server paths are case-sensitive; origins and trailing slashes are not. */
export function shoppingPreferenceKey(serverUrl: string, accountId: string): string | null {
  if (!serverUrl.trim() || !accountId.trim()) return null;
  try {
    const server = new URL(serverUrl.trim());
    if (!['http:', 'https:'].includes(server.protocol)) return null;
    const normalized = `${server.origin}${server.pathname.replace(/\/+$/, '')}`;
    return `mealie_go.shopping_default.v1:${encodeURIComponent(normalized)}:${encodeURIComponent(accountId.trim())}`;
  } catch {
    return null;
  }
}

/** Open the only accessible list or the saved selection from a fresh snapshot. */
export async function restoreShoppingPreference<T extends { id: string }>(
  storage: ShoppingPreferenceStorage,
  key: string,
  refresh: () => Promise<T[] | null>,
  isCurrent: () => boolean,
): Promise<T | null> {
  const [savedId, lists] = await Promise.all([storage.getItem(key).catch(() => null), refresh()]);
  if (!isCurrent() || !lists) return null;
  if (lists.length === 1) return lists[0];
  return lists.find(list => list.id === savedId) ?? null;
}

export async function chooseShoppingPreference<T extends { id: string }>(
  storage: ShoppingPreferenceStorage,
  key: string,
  list: T,
  isCurrent: () => boolean,
  open: (list: T) => void,
): Promise<void> {
  await storage.setItem(key, list.id);
  if (isCurrent()) open(list);
}

/** A detail-to-chooser Back stays there; a new tab visit may open the default again. */
export class ShoppingDefaultEntry {
  private pending = true;

  enterTab(chooserIsActive: boolean): void {
    this.pending = chooserIsActive;
  }

  /** The default has not opened since the last tab entry; a preloaded tab may open it unseen. */
  waiting(): boolean {
    return this.pending;
  }

  consume(choosingList = false): boolean {
    const open = this.pending && !choosingList;
    this.pending = false;
    return open;
  }
}
