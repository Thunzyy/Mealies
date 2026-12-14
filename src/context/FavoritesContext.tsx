import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api } from '../lib/mealieApi';
import { useAuth } from './AuthContext';

interface FavoritesContextType {
  favoriteIds: Set<string>;
  isFavorite: (recipeId: string) => boolean;
  isFavoriteSaving: (recipeId: string) => boolean;
  toggleFavorite: (recipeId: string, slug: string) => Promise<boolean>;
  refresh: () => Promise<void>;
}

const FavoritesContext = createContext<FavoritesContextType>({
  favoriteIds: new Set(),
  isFavorite: () => false,
  isFavoriteSaving: () => false,
  toggleFavorite: async () => false,
  refresh: async () => {},
});

export function useFavorites() {
  return useContext(FavoritesContext);
}

export function FavoritesProvider({ children }: { children: React.ReactNode }) {
  const { user, serverUrl } = useAuth();
  const scope = JSON.stringify([serverUrl, user?.id]);
  const scopeRef = useRef(scope);
  const accountGeneration = useRef(0);
  const [state, setState] = useState({ scope, generation: 0, ids: new Set<string>(), savingIds: new Set<string>() });
  const snapshot = useRef(state);
  const writes = useRef(new Map<string, symbol>());
  const mutationRevision = useRef(0);
  const recipeRevisions = useRef(new Map<string, number>());
  const refreshGeneration = useRef(0);
  const mounted = useRef(true);
  if (scopeRef.current !== scope) {
    scopeRef.current = scope;
    accountGeneration.current += 1;
    snapshot.current = { scope, generation: accountGeneration.current, ids: new Set(), savingIds: new Set() };
    writes.current.clear();
    recipeRevisions.current.clear();
    mutationRevision.current += 1;
    refreshGeneration.current += 1;
  }
  const generation = accountGeneration.current;
  const visibleState = state.generation === generation ? state : snapshot.current;
  const favoriteIds = visibleState.ids;
  const savingIds = visibleState.savingIds;
  const updateState = useCallback((ids: Set<string>, pendingIds: Set<string>) => {
    const next = { scope, generation, ids, savingIds: pendingIds };
    snapshot.current = next;
    setState(next);
  }, [scope, generation]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; refreshGeneration.current += 1; };
  }, []);

  const refresh = useCallback(async () => {
    if (!mounted.current || scopeRef.current !== scope || accountGeneration.current !== generation) return;
    if (!user) { updateState(new Set(), new Set()); return; }
    const request = ++refreshGeneration.current;
    const revisions = new Map(recipeRevisions.current);
    try {
      const ids = await api.getFavoriteRecipeIds(user.id);
      if (mounted.current && scopeRef.current === scope && accountGeneration.current === generation
        && request === refreshGeneration.current) {
        const next = new Set(ids);
        // Adopt unrelated server favorites while preserving local writes that
        // began or completed after this read, including still-pending ones.
        for (const [recipeId, revision] of recipeRevisions.current) {
          if (revision !== revisions.get(recipeId) || writes.current.has(recipeId)) {
            if (snapshot.current.ids.has(recipeId)) next.add(recipeId); else next.delete(recipeId);
          }
        }
        updateState(next, snapshot.current.savingIds);
      }
    } catch {
      // Leave the previous set in place — this is a non-critical enhancement.
    }
  }, [user, scope, generation, updateState]);

  useEffect(() => { void refresh(); }, [refresh]);

  const toggleFavorite = useCallback(async (recipeId: string, slug: string) => {
    if (!mounted.current || !user || scopeRef.current !== scope || accountGeneration.current !== generation || writes.current.has(recipeId)) return false;
    const write = Symbol(recipeId);
    writes.current.set(recipeId, write);
    mutationRevision.current += 1;
    recipeRevisions.current.set(recipeId, mutationRevision.current);
    const isCurrent = () => mounted.current && scopeRef.current === scope && accountGeneration.current === generation;
    const wasFavorite = snapshot.current.ids.has(recipeId);
    const next = new Set(snapshot.current.ids);
    if (wasFavorite) next.delete(recipeId); else next.add(recipeId);
    updateState(next, new Set(snapshot.current.savingIds).add(recipeId));

    try {
      if (wasFavorite) {
        await api.removeFavorite(user.id, slug);
      } else {
        await api.addFavorite(user.id, slug);
      }
      return true;
    } catch {
      if (isCurrent()) {
        const next = new Set(snapshot.current.ids);
        if (wasFavorite) next.add(recipeId); else next.delete(recipeId);
        updateState(next, snapshot.current.savingIds);
      }
      return false;
    } finally {
      if (writes.current.get(recipeId) === write) writes.current.delete(recipeId);
      if (isCurrent()) {
        mutationRevision.current += 1;
        recipeRevisions.current.set(recipeId, mutationRevision.current);
        const pendingIds = new Set(snapshot.current.savingIds);
        pendingIds.delete(recipeId);
        updateState(snapshot.current.ids, pendingIds);
      }
    }
  }, [user, scope, generation, updateState]);

  const isFavorite = useCallback((recipeId: string) => favoriteIds.has(recipeId), [favoriteIds]);
  const isFavoriteSaving = useCallback((recipeId: string) => mounted.current && scopeRef.current === scope
    && accountGeneration.current === generation && writes.current.has(recipeId), [savingIds, scope, generation]);

  return (
    <FavoritesContext.Provider value={{ favoriteIds, isFavorite, isFavoriteSaving, toggleFavorite, refresh }}>
      {children}
    </FavoritesContext.Provider>
  );
}
