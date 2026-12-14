// Only confirmed writes invalidate the weekly planning snapshot. Reading a
// recipe (or changing its local cooking state) must not reload the planning.
let revision = 0;

export function getMealPlanRevision(): number { return revision; }

const listeners = new Set<() => void>();

/** Called after every confirmed meal-plan write; returns the unsubscribe function. */
export function subscribeMealPlanChanges(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function markMealPlanChanged(): void {
  revision += 1;
  for (const listener of listeners) listener();
}

export async function withMealPlanChange<T>(write: Promise<T>): Promise<T> {
  const result = await write;
  markMealPlanChanged();
  return result;
}
