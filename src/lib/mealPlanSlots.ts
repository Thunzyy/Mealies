import type { CreateMealPlanEntry, MealPlanEntry } from '../types';

export function mealSlotOccupied(entries: MealPlanEntry[], date: string, type: string, exceptId?: number): boolean {
  return ['breakfast', 'lunch', 'dinner'].includes(type)
    && entries.some(entry => entry.date === date && entry.entryType === type && entry.id !== exceptId);
}

/** A main meal is already planned for that day and time of day. */
export class MealSlotOccupiedError extends Error {}

const pendingSlots = new Set<string>();

/** Re-read just before a write and serialize this app's writes to a main meal. */
export async function writeAvailableMealSlot(
  data: CreateMealPlanEntry, read: () => Promise<{ items: MealPlanEntry[] }>, write: () => Promise<MealPlanEntry>,
  occupiedError: () => Error, exceptId?: number,
): Promise<MealPlanEntry> {
  if (!['breakfast', 'lunch', 'dinner'].includes(data.entryType)) return write();
  const key = `${data.date}:${data.entryType}`;
  if (pendingSlots.has(key)) throw occupiedError();
  pendingSlots.add(key);
  try {
    const latest = await read();
    if (mealSlotOccupied(latest.items, data.date, data.entryType, exceptId)) throw occupiedError();
    return await write();
  } finally { pendingSlots.delete(key); }
}
