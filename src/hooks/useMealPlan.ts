import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/mealieApi';
import type { MealPlanEntry, CreateMealPlanEntry } from '../types';
import { weekBounds } from '../lib/civilDate';
import { mealPlanMovePayload, type MealDestination } from '../lib/mealPlanPresentation';
import { getMealPlanRevision } from '../lib/mealPlanChanges';

export function useMealPlan(weekDate: Date) {
  const [entries, setEntries] = useState<MealPlanEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const { start, end } = weekBounds(weekDate);
  const range = useRef({ start, end });
  range.current = { start, end };
  const requestGeneration = useRef(0);
  const disposed = useRef(false);
  const loadedRevision = useRef<number | null>(null);
  const pendingRead = useRef<{ generation: number; revision: number } | null>(null);
  // Kept only for this mounted session: revisiting a week need not hide its meals.
  const weeks = useRef(new Map<string, { entries: MealPlanEntry[]; revision: number }>());
  const entriesWeek = useRef<string | null>(null);
  const errorWeek = useRef<string | null>(null);
  // Entries shown before Mealie confirms them use negative ids, never sent to the server.
  const nextPendingId = useRef(0);

  const refresh = useCallback(async () => {
    if (disposed.current || range.current.start !== start || range.current.end !== end) return;
    const generation = ++requestGeneration.current;
    const revision = getMealPlanRevision();
    pendingRead.current = { generation, revision };
    const isCurrent = () => !disposed.current && generation === requestGeneration.current
      && range.current.start === start && range.current.end === end;
    setLoading(true);
    setError(null);
    try {
      const data = await api.getMealPlans(start, end);
      if (isCurrent()) {
        weeks.current.delete(start);
        weeks.current.set(start, { entries: data.items, revision });
        if (weeks.current.size > 6) weeks.current.delete(weeks.current.keys().next().value!);
        entriesWeek.current = start;
        setEntries(data.items);
        loadedRevision.current = revision;
      }
    } catch (e) {
      if (isCurrent()) {
        errorWeek.current = start;
        setError(e instanceof Error ? e.message : 'Failed to load meal plan');
      }
    } finally {
      if (isCurrent()) {
        pendingRead.current = null;
        setLoading(false);
      }
    }
  }, [start, end]);

  const refreshIfChanged = useCallback(async () => {
    const revision = getMealPlanRevision();
    if (loadedRevision.current === revision
      || (pendingRead.current?.generation === requestGeneration.current && pendingRead.current.revision === revision)) return;
    await refresh();
  }, [refresh]);

  useEffect(() => {
    disposed.current = false;
    const cached = weeks.current.get(start);
    entriesWeek.current = cached ? start : null;
    loadedRevision.current = cached?.revision ?? null;
    setEntries(cached?.entries ?? []);
    setError(null);
    if (cached?.revision === getMealPlanRevision()) setLoading(false);
    else void refresh();
    return () => { disposed.current = true; requestGeneration.current += 1; };
  }, [refresh, start]);

  // A write confirmed by this hook is already applied to every cached week: it must not make
  // the next focus reload the whole week. Another write meanwhile keeps the snapshot dirty.
  const adoptOwnWrite = (before: number) => {
    if (getMealPlanRevision() !== before + 1) return;
    if (loadedRevision.current === before && !pendingRead.current) loadedRevision.current = before + 1;
    for (const cached of weeks.current.values()) if (cached.revision === before) cached.revision = before + 1;
  };

  const updateWeeks = (update: (entries: MealPlanEntry[], week: string) => MealPlanEntry[]) => {
    for (const [week, cached] of weeks.current) cached.entries = update(cached.entries, week);
  };

  /**
   * Writes one entry. With a `preview`, the entry is shown at once as pending (negative id) and
   * replaced by the confirmed one, or removed again if Mealie refuses the write.
   */
  const addEntry = useCallback(async (data: CreateMealPlanEntry, preview?: Pick<MealPlanEntry, 'recipe' | 'title'>) => {
    const before = getMealPlanRevision();
    const pendingId = preview ? --nextPendingId.current : null;
    const inRange = (date: string) => !disposed.current && date >= range.current.start && date <= range.current.end;
    if (pendingId !== null) {
      const pending: MealPlanEntry = { id: pendingId, groupId: '', householdId: '', userId: '', ...data, ...preview };
      const pendingWeek = weekBounds(new Date(`${data.date}T12:00:00`)).start;
      updateWeeks((entries, week) => week === pendingWeek ? [...entries, pending] : entries);
      if (inRange(data.date)) setEntries(prev => [...prev, pending]);
    }
    const withoutPending = (entries: MealPlanEntry[]) => pendingId === null ? entries : entries.filter(existing => existing.id !== pendingId);
    let entry: MealPlanEntry;
    try {
      entry = await api.createMealPlan(data);
    } catch (cause) {
      if (pendingId !== null) {
        updateWeeks(withoutPending);
        if (!disposed.current) setEntries(withoutPending);
      }
      throw cause;
    }
    const entryWeek = weekBounds(new Date(`${entry.date}T12:00:00`)).start;
    // The confirmed entry takes the pending one's place, so the row does not jump.
    const confirm = (entries: MealPlanEntry[]) => {
      const others = entries.filter(existing => existing.id !== entry.id);
      const index = pendingId === null ? -1 : others.findIndex(existing => existing.id === pendingId);
      return index < 0 ? [...withoutPending(others), entry] : others.map(existing => existing.id === pendingId ? entry : existing);
    };
    updateWeeks((entries, week) => week === entryWeek ? confirm(entries) : withoutPending(entries));
    if (!disposed.current) setEntries(prev => inRange(entry.date) ? confirm(prev) : withoutPending(prev));
    adoptOwnWrite(before);
  }, []);

  const removeEntry = useCallback(async (id: number) => {
    const before = getMealPlanRevision();
    await api.deleteMealPlan(id, entries.find(entry => entry.id === id));
    for (const cached of weeks.current.values()) cached.entries = cached.entries.filter(entry => entry.id !== id);
    if (!disposed.current) setEntries(prev => prev.filter(e => e.id !== id));
    adoptOwnWrite(before);
  }, [entries]);

  const moveEntry = useCallback(async (entry: MealPlanEntry, destination: MealDestination) => {
    const updated = await api.updateMealPlan(entry.id, mealPlanMovePayload(entry, destination));
    for (const cached of weeks.current.values()) {
      cached.entries = cached.entries.map(existing => existing.id === updated.id ? updated : existing);
    }
    if (!disposed.current && updated.date >= range.current.start && updated.date <= range.current.end) {
      setEntries(prev => prev.map(existing => existing.id === updated.id ? updated : existing));
      // Re-read after confirmation to supersede pre-move snapshots and restore
      // the entire week if navigation changed while the mutation was pending.
      await refresh();
    }
  }, [refresh]);

  const cached = weeks.current.get(start);
  const hasLoaded = entriesWeek.current === start || Boolean(cached);
  const currentError = errorWeek.current === start ? error : null;
  return {
    entries: entriesWeek.current === start ? entries : cached?.entries ?? [],
    loading: loading || (!hasLoaded && !currentError), hasLoaded, error: currentError,
    refresh, refreshIfChanged, addEntry, removeEntry, moveEntry,
    weekStart: start, weekEnd: end,
  };
}
