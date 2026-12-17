import { finishShoppingList } from '../lib/shoppingMode';
import { readSessionCache, writeSessionCache, sessionCacheKey } from '../lib/sessionCache';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { itemName, reportShoppingTripChange } from '../lib/push/activity';
import { api } from '../lib/mealieApi';
import type { ShoppingLabel, ShoppingList, ShoppingListItem, ShoppingListWithItems } from '../types';
import { useAuth } from '../context/AuthContext';
import { shoppingPreferenceKey } from '../lib/shoppingPreference';
import { shoppingProductUsageKey } from '../lib/shoppingProductUsage';
import { shoppingProductHistory } from '../lib/shoppingProductHistory';
import { assignSelectedShoppingItems } from '../lib/shoppingAssignment';
import {
  actorFromUser, claimShoppingItem, claimSelectedShoppingItems, recordShoppingAdditions, ShoppingAttributionError, ShoppingCollaborationError,
  updateShoppingChecked, updateShoppingQuantity, type ShoppingCheckedOptions, type ShoppingTripChange,
} from '../lib/shoppingCollaboration';
import {
  applyShoppingChanges, countShoppingDuplicates, mergeShoppingDuplicates,
  shoppingMergeBlockKey, shoppingMutationGateFor, ShoppingMergeError,
} from '../lib/shoppingMerge';

export function useShoppingLists() {
  const { serverUrl, user, token } = useAuth();
  const scope = shoppingPreferenceKey(serverUrl, user?.id ?? '');
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const requestVersion = useRef(0);
  const requestScope = useMemo(() => ({ serverUrl, token, isCurrent: () => currentScope.current === scope }), [serverUrl, token, scope]);
  const [lists, setLists] = useState<ShoppingList[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const listsRef = useRef<ShoppingList[]>([]);
  listsRef.current = lists;
  /**
   * `quiet` (returning to the tab): lists already shown stay on screen without a spinner,
   * are replaced only when the server answer differs, and a failed check keeps them.
   */
  const pendingRead = useRef<Promise<ShoppingList[] | null> | null>(null);
  const readLists = useCallback(async (quiet: boolean) => {
    const request = ++requestVersion.current;
    const keep = quiet && listsRef.current.length > 0;
    if (!keep) { setLoading(true); setError(null); }
    try {
      const data = await api.getShoppingLists(requestScope);
      if (request !== requestVersion.current || currentScope.current !== scope) return null;
      setLists(previous => JSON.stringify(previous) === JSON.stringify(data.items) ? previous : data.items);
      setError(null);
      return data.items;
    } catch (e) {
      if (request !== requestVersion.current || currentScope.current !== scope) return null;
      if (!keep) setError(e instanceof Error ? e.message : 'Failed to load shopping lists');
      return null;
    } finally {
      if (request === requestVersion.current && currentScope.current === scope) setLoading(false);
    }
  }, [scope, requestScope]);

  const refresh = useCallback(async (quiet = false) => {
    // The tab's first focus arrives while the mount read is running: share it instead of
    // cancelling it with a second identical request.
    if (quiet && pendingRead.current) return pendingRead.current;
    const read = readLists(quiet);
    pendingRead.current = read;
    try { return await read; } finally { if (pendingRead.current === read) pendingRead.current = null; }
  }, [readLists]);

  useEffect(() => {
    currentScope.current = scope;
    pendingRead.current = null;
    setLists([]);
    void refresh();
    return () => { currentScope.current = null; requestVersion.current += 1; };
  }, [refresh, scope]);

  const createList = useCallback(async (name: string) => {
    const list = await api.createShoppingList(name, requestScope);
    if (currentScope.current === scope) setLists(prev => [...prev, list]);
  }, [scope, requestScope]);

  const deleteList = useCallback(async (id: string) => {
    await shoppingMutationGateFor(shoppingMergeBlockKey(serverUrl, id)).run(async () => {
      if (currentScope.current !== scope) return;
      await api.deleteShoppingList(id, requestScope, listsRef.current.find(row => row.id === id)?.name);
      if (currentScope.current === scope) setLists(prev => prev.filter(l => l.id !== id));
    });
  }, [serverUrl, scope, requestScope]);

  return { lists, loading, error, refresh, createList, deleteList };
}

export function useShoppingListDetail(listId: string) {
  const { serverUrl, user, token } = useAuth();
  const scope = JSON.stringify([serverUrl, user?.id, listId]);
  const activeScope = useRef(scope);
  activeScope.current = scope;
  const generation = useRef(0);
  const writing = useRef(false);
  const reading = useRef(0);
  const requestScope = useMemo(() => ({ serverUrl, token, isCurrent: () => activeScope.current === scope }), [serverUrl, token, scope]);
  const cacheKey = sessionCacheKey(requestScope, `shopping:${user?.id}:${listId}`);
  const [list, setList] = useState<ShoppingListWithItems | null>(() => readSessionCache<ShoppingListWithItems>(cacheKey) ?? null);
  const [labels, setLabels] = useState<ShoppingLabel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mergeBusy, setMergeBusy] = useState(false);
  const [mergeBlocked, setMergeBlocked] = useState(true);
  const [mergeBlockedReason, setMergeBlockedReason] = useState<string | null>(null);
  const [mutationBusy, setMutationBusy] = useState(false);
  const blockKey = shoppingMergeBlockKey(serverUrl, listId);
  const mutationGate = shoppingMutationGateFor(blockKey);

  const runMutation = useCallback(<T,>(operation: () => Promise<T>) => mutationGate.run(async () => {
    if (activeScope.current !== scope) throw new Error('Session changed');
    generation.current += 1;
    writing.current = true;
    setMutationBusy(true);
    try {
      return await operation();
    } finally {
      if (activeScope.current === scope) {
        writing.current = false;
        setMutationBusy(false);
      }
    }
  }), [mutationGate, scope]);

  useEffect(() => {
    let active = true;
    setMergeBlocked(true);
    setMergeBlockedReason(null);
    AsyncStorage.getItem(blockKey).then(pending => {
      if (!active) return;
      setMergeBlocked(Boolean(pending));
      setMergeBlockedReason(pending ? 'Une fusion précédente doit être vérifiée dans Mealie complet avant de recommencer.' : null);
    }).catch(() => {
      if (!active) return;
      setMergeBlockedReason('Impossible de vérifier l’état de la fusion précédente. Réessayez après avoir relancé l’application.');
    });
    return () => { active = false; };
  }, [blockKey]);

  // silent: no spinner, an unchanged answer keeps the same list. afterWrite: our own write just landed,
  // so the quiet read runs even while the write gate is still held.
  const refresh = useCallback(async (silent = false, afterWrite = false) => {
    if (activeScope.current !== scope || (silent && !afterWrite && (writing.current || reading.current))) return;
    const requestGeneration = ++generation.current;
    reading.current = requestGeneration;
    if (!silent) setLoading(true);
    try {
      // The periodic check reads only the list; labels change rarely and come with a full load.
      const [data, labelData] = await Promise.all([
        api.getShoppingList(listId, requestScope),
        silent ? null : api.getShoppingLabels().catch(() => ({ items: [] })),
      ]);
      if (activeScope.current !== scope || requestGeneration !== generation.current) return;
      // An unchanged answer keeps the same object, so the long list is not rendered again.
      setList(previous => silent && JSON.stringify(previous) === JSON.stringify(data) ? previous : data);
      writeSessionCache(cacheKey, data);
      if (labelData) setLabels(labelData.items);
      setError(null);
    } catch (e) {
      if (activeScope.current === scope && requestGeneration === generation.current) {
        setError(e instanceof Error ? e.message : 'Failed to load list');
      }
    } finally {
      if (reading.current === requestGeneration) reading.current = 0;
      if (activeScope.current === scope && requestGeneration === generation.current) setLoading(false);
    }
  }, [listId, scope, requestScope, cacheKey]);

  useEffect(() => {
    activeScope.current = scope;
    setList(readSessionCache<ShoppingListWithItems>(cacheKey) ?? null);
    setLabels([]);
    writing.current = false;
    setMutationBusy(false);
    void refresh();
    return () => { activeScope.current = ''; generation.current += 1; };
  }, [refresh, scope, cacheKey]);

  const transport = useMemo(() => ({
    readList: (id: string) => api.getShoppingList(id, requestScope),
    update: (item: ShoppingListItem) => api.updateShoppingItem(item.id, item, requestScope),
  }), [requestScope]);

  const addItem = useCallback((note: string, quantity?: number, labelId?: string) => runMutation(async () => {
    if (!user) throw new Error('Session unavailable');
    const before = await transport.readList(listId);
    const changes = await api.addShoppingItem(listId, note, quantity, labelId, requestScope, before.name);
    // Ranking is local and must never turn a confirmed server write into a failure.
    void shoppingProductHistory.record(shoppingProductUsageKey(serverUrl, user.id), note).catch(() => undefined);
    if (activeScope.current !== scope) return;
    setList(prev => prev ? { ...prev, listItems: applyShoppingChanges(prev.listItems, changes) } : prev);
    try {
      await recordShoppingAdditions(before.listItems, [...changes.createdItems, ...changes.updatedItems], actorFromUser(user), transport,
        { createdItemIds: changes.createdItems.map(item => item.id) });
    } catch (error) {
      await refresh();
      if (error instanceof ShoppingAttributionError) throw error;
      throw new ShoppingAttributionError(0);
    }
    await refresh();
  }), [listId, runMutation, refresh, scope, user, transport, requestScope, serverUrl]);

  const onTripChange = useCallback((item: ShoppingListItem, change: ShoppingTripChange, memberIds: string[]) => {
    if (requestScope.isCurrent() && item.shoppingListId === listId) {
      reportShoppingTripChange(requestScope, item, change, memberIds, list?.name);
    }
  }, [requestScope, listId, list?.name]);

  const toggleItem = useCallback((item: ShoppingListItem, options: ShoppingCheckedOptions = {}) => runMutation(async () => {
    if (!user) throw new Error('Session unavailable');
    if (item.shoppingListId !== listId) throw new ShoppingCollaborationError('conflict');
    const intentScope = { ...requestScope, isCurrent: () => requestScope.isCurrent() && (options.isCurrent?.() ?? true) };
    const checkedTransport = {
      onTripChange,
      readList: (id: string) => api.getShoppingList(id, intentScope),
      update: (payload: ShoppingListItem) => api.updateShoppingItem(payload.id, payload, intentScope),
    };
    try {
      const changes = await updateShoppingChecked(item, actorFromUser(user), !item.checked, checkedTransport,
        { ...options, isCurrent: intentScope.isCurrent });
      if (activeScope.current !== scope) return;
      if (!intentScope.isCurrent()) { await refresh(); return; }
      setList(prev => prev
      ? { ...prev, listItems: applyShoppingChanges(prev.listItems, changes) }
      : prev
      );
    } catch (error) { await refresh(); throw error; }
  }), [runMutation, user, scope, refresh, listId, requestScope, onTripChange]);

  const updateQuantity = (item: ShoppingListItem, quantity: number | undefined, isCurrent: () => boolean) => runMutation(async () => {
    if (item.shoppingListId !== listId) throw new ShoppingCollaborationError('conflict');
    const intentScope = { ...requestScope, isCurrent: () => requestScope.isCurrent() && isCurrent() };
    const quantityTransport = {
      readList: (id: string) => api.getShoppingList(id, intentScope),
      update: (payload: ShoppingListItem) => api.updateShoppingItem(payload.id, payload, intentScope),
    };
    try {
      const changes = await updateShoppingQuantity(item, quantity, quantityTransport, intentScope.isCurrent);
      if (activeScope.current !== scope) return;
      if (!intentScope.isCurrent()) { await refresh(); return; }
      setList(prev => prev ? { ...prev, listItems: applyShoppingChanges(prev.listItems, changes) } : prev);
    } catch (error) { await refresh(); throw error; }
  });

  const claimItem = (item: ShoppingListItem, claimed: boolean, isCurrent: () => boolean) => runMutation(async () => {
    if (!user) throw new Error('Session unavailable');
    const intentScope = { ...requestScope, isCurrent: () => requestScope.isCurrent() && isCurrent() };
    const claimTransport = {
      onTripChange,
      readList: (id: string) => api.getShoppingList(id, intentScope),
      update: (payload: ShoppingListItem) => api.updateShoppingItem(payload.id, payload, intentScope),
    };
    try {
      const changes = await claimShoppingItem(item, actorFromUser(user), claimed, claimTransport, intentScope.isCurrent);
      if (activeScope.current !== scope) return;
      if (!intentScope.isCurrent()) { await refresh(); return; }
      setList(prev => prev ? { ...prev, listItems: applyShoppingChanges(prev.listItems, changes) } : prev);
    } catch (error) { await refresh(); throw error; }
  });

  const claimItems = (items: ShoppingListItem[], isCurrent: () => boolean) => runMutation(async () => {
    if (!user) throw new Error('Session unavailable');
    if (items.some(item => item.shoppingListId !== listId)) throw new ShoppingCollaborationError('conflict');
    const intentScope = { ...requestScope, isCurrent: () => requestScope.isCurrent() && isCurrent() };
    const batchTransport = {
      onTripChange,
      readList: (id: string) => api.getShoppingList(id, intentScope),
      update: (payload: ShoppingListItem) => api.updateShoppingItem(payload.id, payload, intentScope),
    };
    const result = await claimSelectedShoppingItems(items, actorFromUser(user), batchTransport, intentScope.isCurrent);
    // Successful writes cannot be rolled back by leaving the mode. Reload their current server state, quietly.
    if (activeScope.current === scope) await refresh(true, true);
    return result;
  });

  const assignItems = (items: ShoppingListItem[], assigneeId: string | null, isCurrent: () => boolean) => runMutation(async () => {
    if (!user || items.some(item => item.shoppingListId !== listId)) throw new ShoppingCollaborationError('conflict');
    const intentScope = { ...requestScope, isCurrent: () => requestScope.isCurrent() && isCurrent() };
    const result = await assignSelectedShoppingItems(items, assigneeId, user, {
      onTripChange,
      readList: id => api.getShoppingList(id, intentScope),
      readMembers: () => api.getHouseholdMembers(intentScope),
      update: payload => api.updateShoppingItem(payload.id, payload, intentScope),
    }, intentScope.isCurrent);
    if (activeScope.current === scope) await refresh(true, true);
    return result;
  });

  const deleteItem = useCallback((itemId: string) => runMutation(async () => {
    const item = list?.listItems.find(row => row.id === itemId);
    await api.deleteShoppingItem(itemId, requestScope, { screen: 'shopping', listId, list: list?.name, name: item && itemName(item) });
    if (activeScope.current !== scope) return;
    setList(prev => prev
      ? { ...prev, listItems: prev.listItems.filter(i => i.id !== itemId) }
      : prev
    );
  }), [runMutation, requestScope, scope, list, listId]);

  const finishShopping = useCallback((isCurrent: () => boolean) => runMutation(async () => {
    const current = () => activeScope.current === scope && isCurrent();
    try {
      // Checkout is one local action. Do not send a removal alert for every purchase.
      await finishShoppingList(listId, list?.listItems ?? [],
        async () => (await api.getShoppingList(listId, requestScope)).listItems,
        id => api.deleteShoppingItem(id, requestScope, false), current);
    } finally {
      // Reconcile partial failures too, so another attempt only retries outstanding rows.
      await refresh(true, true);
    }
  }), [runMutation, scope, listId, list, requestScope, refresh]);

  // Mealie's own meal-plan endpoint takes an arbitrary start/end date range
  // (no "one week at a time" restriction server-side) -- this fetches one or
  // more ranges and deduplicates overlapping entries by their server ID.
  // Separate meals with the same recipe each need their own ingredients.
  const addFromMealPlanWeeks = useCallback((weeks: { start: string; end: string }[], withoutQuantities = false) => runMutation(async () => {
    if (weeks.length === 0) return 0;
    const mealPlans = await Promise.all(weeks.map(w => api.getMealPlans(w.start, w.end)));
    const entries = new Map(mealPlans.flatMap(mp => mp.items).map(entry => [entry.id, entry]));
    const recipeIds = [...entries.values()].flatMap(entry => entry.recipeId ? [entry.recipeId] : []);
    if (recipeIds.length === 0) return 0;
    if (!user) throw new Error('Session unavailable');
    await api.addRecipesToShoppingList(listId, recipeIds, 1, actorFromUser(user), requestScope, undefined, withoutQuantities);
    await refresh();
    return recipeIds.length;
  }), [listId, refresh, runMutation, user, requestScope]);

  const addRecipes = useCallback((recipeIds: string[], withoutQuantities = false) => runMutation(async () => {
    if (recipeIds.length === 0) return;
    if (!user) throw new Error('Session unavailable');
    await api.addRecipesToShoppingList(listId, recipeIds, 1, actorFromUser(user), requestScope, undefined, withoutQuantities);
    await refresh();
  }), [listId, refresh, runMutation, user, requestScope]);

  const removeRecipe = useCallback((recipeId: string) => runMutation(async () => {
    await api.removeRecipeFromShoppingList(listId, recipeId, 1, requestScope,
      list?.recipeReferences?.find(ref => ref.recipeId === recipeId)?.recipe.name);
    await refresh();
  }), [listId, refresh, runMutation, requestScope, list]);

  const mergeDuplicates = useCallback(() => runMutation(async () => {
    if (mergeBlocked) return 0;
    setMergeBusy(true);
    let pendingWrite = false;
    try {
      if (await AsyncStorage.getItem(blockKey)) {
        setMergeBlocked(true);
        setMergeBlockedReason('Une fusion précédente doit être vérifiée dans Mealie complet avant de recommencer.');
        return 0;
      }
      // Re-read shared data just before writing; the UI snapshot may be stale.
      const fresh = await transport.readList(listId);
      if (activeScope.current !== scope) throw new Error('Session changed');
      setList(fresh);
      if (countShoppingDuplicates(fresh.listItems) === 0) return 0;
      // Persist before dispatch so an app restart cannot turn a lost response
      // into an automatic retry of a potentially committed operation.
      await AsyncStorage.setItem(blockKey, 'pending');
      pendingWrite = true;
      const result = await mergeShoppingDuplicates(fresh.listItems, {
        update: transport.update,
      });
      setList({ ...fresh, listItems: result.items });
      await AsyncStorage.removeItem(blockKey);
      return result.removedCount;
    } catch (failure) {
      if (pendingWrite) {
        setMergeBlocked(true);
        setMergeBlockedReason(failure instanceof ShoppingMergeError ? failure.message : 'Vérifiez la fusion dans Mealie complet avant de recommencer.');
        await refresh();
      }
      throw failure;
    } finally {
      setMergeBusy(false);
    }
  }), [listId, blockKey, mergeBlocked, refresh, runMutation, transport, scope]);

  // Explicit user acknowledgement only; a refresh is not proof that a lost
  // write response was reconciled, so it must never clear this marker itself.
  const clearMergeBlock = useCallback(() => runMutation(async () => {
    const fresh = await transport.readList(listId);
    if (activeScope.current !== scope) throw new Error('Session changed');
    await AsyncStorage.removeItem(blockKey);
    setList(fresh);
    setMergeBlocked(false);
    setMergeBlockedReason(null);
  }), [listId, blockKey, runMutation, transport, scope]);

  const duplicateCount = countShoppingDuplicates(list?.listItems ?? []);

  return {
    list, labels, loading, error, refresh,
    addItem, toggleItem, updateQuantity, claimItem, claimItems, assignItems, deleteItem, finishShopping,
    addFromMealPlanWeeks, addRecipes, removeRecipe, mergeDuplicates, duplicateCount,
    mergeBusy, mergeBlocked, mergeBlockedReason, clearMergeBlock,
    mutationBusy: mutationBusy || loading,
  };
}
