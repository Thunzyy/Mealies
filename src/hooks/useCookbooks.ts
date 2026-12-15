import { useCallback, useEffect, useRef, useState } from 'react';
import { cachedLibrary, rememberLibrary, invalidateCookbookPage } from '../lib/cookbookCache';
import { api } from '../lib/mealieApi';
import type { Cookbook, CookbookInput } from '../types';

export function useCookbooks(profileHouseholdId?: string) {
  const cached = cachedLibrary();
  const [householdId, setHouseholdId] = useState(profileHouseholdId ?? cached?.householdId);
  const [cookbooks, setCookbooks] = useState<Cookbook[]>(cached?.items ?? []);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState<string | null>(null);
  const latestRead = useRef(0);
  useEffect(() => () => { latestRead.current++; }, []);

  const loaded = useRef(Boolean(cached));
  const pending = useRef<number | null>(null);
  /** `quiet` (returning to the tab): keep the books on screen and swap them only when they changed. */
  const refresh = useCallback(async (quiet = false) => {
    if (quiet && pending.current === latestRead.current) return;
    const read = ++latestRead.current;
    pending.current = read;
    const keep = quiet && loaded.current;
    if (!keep) { setLoading(true); setError(null); }
    try {
      const [data, owner] = await Promise.all([
        api.getCookbooks(), profileHouseholdId ?? api.getCookbookHousehold().then(household => household.id),
      ]);
      if (read === latestRead.current) {
        rememberLibrary(data.items, owner);
        loaded.current = true;
        setCookbooks(previous => JSON.stringify(previous) === JSON.stringify(data.items) ? previous : data.items);
        setHouseholdId(owner);
        setError(null);
      }
    } catch (e) {
      if (read === latestRead.current && !keep) setError(e instanceof Error ? e.message : 'Failed to load cookbooks');
    } finally {
      if (pending.current === read) pending.current = null;
      if (read === latestRead.current) setLoading(false);
    }
  }, [profileHouseholdId]);

  const createCookbook = useCallback(async (data: CookbookInput) => {
    const cookbook = await api.createCookbook(data);
    setCookbooks(prev => [...prev.filter(book => book.id !== cookbook.id), cookbook]);
    void refresh();
    return cookbook;
  }, [refresh]);

  const updateCookbook = useCallback(async (id: string, data: CookbookInput) => {
    const cookbook = await api.updateCookbook(id, data);
    invalidateCookbookPage(id);
    setCookbooks(prev => prev.map(c => c.id === id ? cookbook : c));
    void refresh();
    return cookbook;
  }, [refresh]);

  const deleteCookbook = useCallback(async (id: string) => {
    await api.deleteCookbook(id, cookbooks.find(book => book.id === id)?.name);
    invalidateCookbookPage(id);
    setCookbooks(prev => prev.filter(c => c.id !== id));
    void refresh();
  }, [refresh, cookbooks]);

  return { cookbooks, householdId, loading, error, refresh, createCookbook, updateCookbook, deleteCookbook };
}
