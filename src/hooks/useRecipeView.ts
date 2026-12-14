import { useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type RecipeView = 'compact' | 'expanded' | 'grid';
const KEY = 'recipe-list-view';

export function useRecipeView() {
  const [view, setView] = useState<RecipeView>('grid');
  const [ready, setReady] = useState(false);
  const saving = useRef(false);
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(KEY).then(saved => {
      if (alive && (saved === 'compact' || saved === 'expanded' || saved === 'grid')) setView(saved);
    }).catch(() => { /* Keep the default when local storage cannot be read. */ })
      .finally(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, []);
  const choose = async (next: RecipeView) => {
    if (!ready || saving.current) return;
    saving.current = true;
    try { await AsyncStorage.setItem(KEY, next); setView(next); }
    finally { saving.current = false; }
  };
  return { view, ready, choose };
}
