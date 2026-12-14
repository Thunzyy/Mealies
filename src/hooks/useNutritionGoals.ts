import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_NUTRITION_GOALS, nutritionGoalsKey, readNutritionGoals, type NutritionGoals } from '../lib/nutritionGoals';
import { readWithRestore } from '../lib/reinstallBackup';
import { reinstallBackup } from '../lib/reinstallBackupStore';

// Settings saves, Planning and the random week read: every mounted hook re-reads after a save.
const listeners = new Set<() => void>();

/** Called after every save attempt, for readers outside React (the home-screen widgets). */
export function subscribeNutritionGoals(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The signed-in account's daily nutrition goals on this device, with a copy that survives a reinstall. Nothing is sent to Mealie. */
export function useNutritionGoals() {
  const { serverUrl, user } = useAuth();
  const key = user ? nutritionGoalsKey(serverUrl, user.id) : null;
  const [state, setState] = useState<{ key: string | null; goals: NutritionGoals; loaded: boolean }>(
    () => ({ key, goals: DEFAULT_NUTRITION_GOALS, loaded: false }));
  const alive = useRef(true);
  const read = useCallback(() => {
    if (!key) { setState({ key, goals: DEFAULT_NUTRITION_GOALS, loaded: true }); return; }
    readWithRestore(AsyncStorage, reinstallBackup, key).then(raw => {
      if (alive.current) setState({ key, goals: readNutritionGoals(raw), loaded: true });
    }, () => { if (alive.current) setState({ key, goals: DEFAULT_NUTRITION_GOALS, loaded: true }); });
  }, [key]);
  useEffect(() => {
    alive.current = true;
    read();
    listeners.add(read);
    return () => { alive.current = false; listeners.delete(read); };
  }, [read]);

  /** Resolves false when the device could not store them; the previous goals stay in place. */
  const save = useCallback(async (next: NutritionGoals) => {
    if (!key) return false;
    try {
      const raw = JSON.stringify(next);
      await AsyncStorage.setItem(key, raw);
      await reinstallBackup.write(key, raw).catch(() => undefined);
      return true;
    } catch {
      return false;
    } finally {
      for (const listener of listeners) listener();
    }
  }, [key]);

  // A goal read for another account is never shown, even for one render.
  const current = state.key === key;
  return { goals: current ? state.goals : DEFAULT_NUTRITION_GOALS, loaded: current && state.loaded, save };
}
