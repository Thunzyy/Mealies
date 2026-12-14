/**
 * Looping wheel arithmetic: a column repeats its values `cycles` times so it can be
 * scrolled past either end, like the iOS time picker, and is recentered on the middle
 * copy after each stop so the ends are never reached.
 */
export const WHEEL_CYCLES = 11;

/** Index of the value shown at an absolute row, wrapping in both directions. */
export function wheelValueIndex(row: number, length: number): number {
  return ((row % length) + length) % length;
}

/** The absolute row of a value index in the middle copy of the column. */
export function wheelCenterRow(index: number, length: number, cycles = WHEEL_CYCLES): number {
  return Math.floor(cycles / 2) * length + index;
}
