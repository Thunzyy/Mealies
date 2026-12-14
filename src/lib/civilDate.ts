export interface CivilDateRange {
  start: string;
  end: string;
}

/** Mealie date-only fields belong to the device's calendar, not to UTC. */
export function formatCivilDate(date: Date): string {
  if (!Number.isFinite(date.getTime())) throw new RangeError('Invalid calendar date');
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function weekBounds(date: Date): CivilDateRange {
  const monday = new Date(date);
  // Noon avoids a midnight DST transition while setDate retains calendar days.
  monday.setHours(12, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { start: formatCivilDate(monday), end: formatCivilDate(sunday) };
}
