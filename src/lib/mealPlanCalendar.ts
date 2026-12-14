/** Keep planning navigation on local calendar days, including DST changes. */
export function calendarDay(date: Date): Date {
  if (!Number.isFinite(date.getTime())) throw new RangeError('Invalid calendar date');
  const day = new Date(date);
  day.setHours(12, 0, 0, 0);
  return day;
}

export function addCalendarDays(date: Date, amount: number): Date {
  if (!Number.isInteger(amount)) throw new RangeError('Calendar day count must be an integer');
  const day = calendarDay(date);
  day.setDate(day.getDate() + amount);
  return day;
}

export function mondayOfCalendarWeek(date: Date): Date {
  return addCalendarDays(date, -((date.getDay() + 6) % 7));
}

export function weekCalendarDays(weekStart: Date): Date[] {
  const monday = mondayOfCalendarWeek(weekStart);
  return Array.from({ length: 7 }, (_, index) => addCalendarDays(monday, index));
}
