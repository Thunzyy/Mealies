import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '../context/AuthContext';
import { planPortionsKey, prunePlanPortions, readPlanPortions, withEntryPortions, type EntryPortions, type PlanPortions } from '../lib/planPortions';

// The random week writes, Planning and Settings read: every mounted hook re-reads after a write.
const listeners = new Set<() => void>();
// Writes run one after another so two quick changes never overwrite each other.
let queue: Promise<unknown> = Promise.resolve();

/** Called after every write attempt, for readers outside React (the home-screen widgets). */
export function subscribePlanPortions(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Meals of the signed-in account planned as double portions on this device. Nothing is sent to Mealie. */
export function usePlanPortions() {
  const { serverUrl, user } = useAuth();
  const key = user ? planPortionsKey(serverUrl, user.id) : null;
  const [state, setState] = useState<{ key: string | null; portions: PlanPortions }>(() => ({ key, portions: {} }));
  const alive = useRef(true);
  const read = useCallback(() => {
    if (!key) { setState({ key, portions: {} }); return; }
    AsyncStorage.getItem(key).then(raw => {
      if (alive.current) setState({ key, portions: readPlanPortions(raw) });
    }, () => { if (alive.current) setState({ key, portions: {} }); });
  }, [key]);
  useEffect(() => {
    alive.current = true;
    read();
    listeners.add(read);
    return () => { alive.current = false; listeners.delete(read); };
  }, [read]);

  /** Several entries at once (a saved random week); resolves false when the device could not store them. */
  const setPortions = useCallback((changes: readonly { entryId: number; date: string; portions: EntryPortions }[]) => {
    if (!key || !changes.length) return Promise.resolve(false);
    const write = queue.then(async () => {
      let next = prunePlanPortions(readPlanPortions(await AsyncStorage.getItem(key)));
      for (const change of changes) next = withEntryPortions(next, change.entryId, change.date, change.portions);
      await AsyncStorage.setItem(key, JSON.stringify(next));
      return true;
    }).catch(() => false).finally(() => { for (const listener of listeners) listener(); });
    queue = write;
    return write;
  }, [key]);

  // Portions read for another account are never applied, even for one render.
  return { portions: state.key === key ? state.portions : {}, setPortions };
}
