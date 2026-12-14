import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type MealPlanView = 'expanded' | 'compact';
const KEY = 'meal-plan-view';

export function useMealPlanView() {
  const [view, applyView] = useState<MealPlanView>('expanded');
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const mounted = useRef(true);
  const saveInFlight = useRef(false);
  const choiceRevision = useRef(0);
  const currentView = useRef<MealPlanView>('expanded');

  useEffect(() => {
    let alive = true;
    mounted.current = true;
    const revision = choiceRevision.current;
    AsyncStorage.getItem(KEY).then(saved => {
      if (alive && revision === choiceRevision.current && (saved === 'expanded' || saved === 'compact')) {
        currentView.current = saved;
        applyView(saved);
      }
    }).catch(() => { /* Keep the detailed view when local storage cannot be read. */ })
      .finally(() => { if (alive) setReady(true); });
    return () => { alive = false; mounted.current = false; };
  }, []);

  const setView = useCallback(async (next: MealPlanView): Promise<void> => {
    if (!mounted.current || saveInFlight.current) return;
    saveInFlight.current = true;
    choiceRevision.current++;
    const previous = currentView.current;
    currentView.current = next;
    applyView(next);
    setSaving(true);
    try {
      await AsyncStorage.setItem(KEY, next);
    } catch (error) {
      currentView.current = previous;
      if (mounted.current) applyView(previous);
      throw error;
    } finally {
      saveInFlight.current = false;
      if (mounted.current) setSaving(false);
    }
  }, []);

  return { view, ready, saving, setView };
}
