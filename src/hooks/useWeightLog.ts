import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '../context/AuthContext';
import { readWeightLog, serializeWeightLog, weightLogKey, type WeighIn } from '../lib/weightLog';
import { readWithRestore } from '../lib/reinstallBackup';
import { reinstallBackup } from '../lib/reinstallBackupStore';

// The weight page writes, the profile card reads: every mounted hook re-reads after a save.
const listeners = new Set<() => void>();

/** The signed-in account's weigh-ins on this device, with a copy that survives a reinstall. Nothing is sent to Mealie. */
export function useWeightLog() {
  const { serverUrl, user } = useAuth();
  const key = user ? weightLogKey(serverUrl, user.id) : null;
  const [state, setState] = useState<{ key: string | null; entries: WeighIn[]; loaded: boolean }>(() => ({ key, entries: [], loaded: false }));
  const alive = useRef(true);
  const read = useCallback(() => {
    if (!key) { setState({ key, entries: [], loaded: true }); return; }
    readWithRestore(AsyncStorage, reinstallBackup, key).then(raw => {
      if (alive.current) setState({ key, entries: readWeightLog(raw), loaded: true });
    }, () => { if (alive.current) setState({ key, entries: [], loaded: true }); });
  }, [key]);
  useEffect(() => {
    alive.current = true;
    read();
    listeners.add(read);
    return () => { alive.current = false; listeners.delete(read); };
  }, [read]);

  /** Applies a change to the stored list (read fresh, so another screen's weigh-in is kept); false when it could not be stored. */
  const update = useCallback(async (change: (entries: WeighIn[]) => WeighIn[]) => {
    if (!key) return false;
    try {
      const fresh = readWeightLog(await readWithRestore(AsyncStorage, reinstallBackup, key));
      const raw = serializeWeightLog(change(fresh));
      await AsyncStorage.setItem(key, raw);
      await reinstallBackup.write(key, raw).catch(() => undefined);
      return true;
    } catch {
      return false;
    } finally {
      for (const listener of listeners) listener();
    }
  }, [key]);

  const current = state.key === key;
  return { entries: current ? state.entries : [], loaded: current && state.loaded, update };
}
