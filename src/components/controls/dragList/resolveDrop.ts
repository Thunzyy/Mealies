// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/drag-list/resolve-drop.ts,
// licensed under the GNU AGPL-3.0. Changes: single quotes, and the heading read through a narrowed row; no change in behaviour.

/** A drag list's row: a heading opens a section, an item is what a hold lifts. */
export type DragRow<H, T> =
  | { kind: 'heading'; key: string; value: H }
  | { kind: 'item'; key: string; value: T };

export type Drop<H, T> = {
  item: T;
  /** The heading row above where the item landed, or null above the first heading. */
  heading: H | null;
  /** The rows in their new order. */
  rows: DragRow<H, T>[];
};

/** The item at `from` moved to `to`: the rows in their new order and the heading it now sits under. */
export function resolveDrop<H, T>(rows: DragRow<H, T>[], from: number, to: number): Drop<H, T> | null {
  const moved = rows[from];
  if (moved?.kind !== 'item') return null;
  const next = [...rows];
  const [row] = next.splice(from, 1);
  next.splice(to, 0, row);
  const above = next.slice(0, to).findLast(entry => entry.kind === 'heading');
  return { item: moved.value, heading: above?.kind === 'heading' ? above.value : null, rows: next };
}
