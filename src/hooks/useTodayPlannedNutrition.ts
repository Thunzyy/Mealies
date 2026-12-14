import { useEffect, useRef, useState } from 'react';
import { formatCivilDate } from '../lib/civilDate';
import { api } from '../lib/mealieApi';
import { subscribeMealPlanChanges } from '../lib/mealPlanChanges';
import { dayNutritionTotal, type DayNutritionTotal } from '../lib/planningNutrition';
import type { MealPlanEntry } from '../types';
import { usePlanningNutrition } from './usePlanningNutrition';
import { usePlanPortions } from './usePlanPortions';
import { entryPortions, portionedState } from '../lib/planPortions';

export type TodayPlannedNutrition =
  | { status: 'loading' | 'failed' }
  /** `total` is null when nothing is planned today or no planned dish has values. */
  | { status: 'ready'; entries: number; total: DayNutritionTotal | null };

/**
 * One serving of every dish planned today in Mealie, summed like the detailed planning day.
 * Read only while `enabled`: once even while the screen is preloaded unseen, again each time it is
 * `shown` and after a confirmed planning write. Nothing is written to Mealie.
 */
export function useTodayPlannedNutrition(enabled: boolean, shown = true): TodayPlannedNutrition {
  const [entries, setEntries] = useState<MealPlanEntry[] | null>(null);
  const read = useRef(false);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => subscribeMealPlanChanges(() => setRevision(value => value + 1)), []);
  useEffect(() => {
    if (!enabled || (!shown && read.current)) return;
    read.current = true;
    let current = true;
    const today = formatCivilDate(new Date());
    api.getMealPlans(today, today).then(page => {
      if (!current) return;
      setEntries(page.items.filter(entry => entry.date === today));
      setFailed(false);
    }, () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [enabled, revision, shown]);
  const nutrition = usePlanningNutrition(entries ?? [], enabled && entries != null);
  const { portions } = usePlanPortions();
  if (failed && entries == null) return { status: 'failed' };
  if (entries == null) return { status: 'loading' };
  const states = entries.map(entry => portionedState(nutrition(entry), entryPortions(portions, entry.id)));
  if (states.some(state => state.status === 'pending')) return { status: 'loading' };
  return { status: 'ready', entries: entries.length, total: dayNutritionTotal(states, { minEntries: 1 }) };
}
