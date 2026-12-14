import type { ShoppingListItem, ShoppingListItemsCollection } from '../types';

export interface ShoppingMergeTransport {
  update: (item: ShoppingListItem) => Promise<ShoppingListItemsCollection>;
}

export interface ShoppingMergeResult {
  items: ShoppingListItem[];
  removedCount: number;
}

export class ShoppingMutationGate {
  private running = false;

  async run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.running) throw new Error('Une modification de la liste est déjà en cours. Attendez sa fin avant de réessayer.');
    this.running = true;
    try {
      return await operation();
    } finally {
      this.running = false;
    }
  }
}

// Keep an in-flight operation protected if its screen is closed and reopened.
const mutationGates = new Map<string, ShoppingMutationGate>();

export function shoppingMutationGateFor(key: string): ShoppingMutationGate {
  let gate = mutationGates.get(key);
  if (!gate) {
    gate = new ShoppingMutationGate();
    mutationGates.set(key, gate);
  }
  return gate;
}

export class ShoppingMergeError extends Error {
  readonly status: 'partial' | 'ambiguous';

  constructor(readonly completedCount: number) {
    super(completedCount
      ? `${completedCount} doublon(s) fusionné(s). La suite n'est pas confirmée. Vérifiez la liste dans Mealie avant de recommencer.`
      : 'La fusion n’est pas confirmée. Vérifiez les quantités dans Mealie avant de recommencer.');
    this.name = 'ShoppingMergeError';
    this.status = completedCount ? 'partial' : 'ambiguous';
  }
}

function foodId(item: ShoppingListItem): string | null {
  return item.foodId ?? item.food?.id ?? null;
}

function unitId(item: ShoppingListItem): string | null {
  return item.unitId ?? item.unit?.id ?? null;
}

function metadata(item: ShoppingListItem): string {
  return JSON.stringify([
    item.shoppingListId, foodId(item), unitId(item), item.note ?? '',
    item.isFood, item.labelId ?? item.label?.id ?? null, item.extras ?? {},
  ]);
}

function referenceTotals(items: ShoppingListItem[]): string | null {
  const refs = new Map<string, { quantity: number; scale: number; note: string }>();
  for (const item of items) {
    for (const ref of item.recipeReferences ?? []) {
      const scale = ref.recipeScale ?? 1;
      if (!Number.isFinite(scale) || !Number.isFinite(ref.recipeQuantity) || scale < 0) return null;
      const existing = refs.get(ref.recipeId);
      if (existing && (existing.quantity !== ref.recipeQuantity || existing.note !== (ref.recipeNote ?? ''))) {
        // The server merges references by recipe ID; distinct ingredient lines
        // from the same recipe must not lose their different amounts or notes.
        return null;
      }
      refs.set(ref.recipeId, {
        quantity: ref.recipeQuantity,
        scale: (existing?.scale ?? 0) + scale,
        note: ref.recipeNote ?? '',
      });
    }
  }
  return JSON.stringify([...refs].sort(([left], [right]) => left.localeCompare(right)));
}

/** Conservative subset of Mealie 3.17's server-side merging rules. */
function shoppingMergeGroups(items: ShoppingListItem[]): ShoppingListItem[][] {
  const buckets = new Map<string, ShoppingListItem[]>();
  for (const item of items) {
    if (item.checked) continue;
    const food = foodId(item);
    const note = item.note ?? '';
    if (!food && !note.trim()) continue;
    // Include every possible server target in the bucket, even incompatible
    // units/labels: PUT may choose any one of these, not a client-selected ID.
    const key = JSON.stringify([item.shoppingListId, food, food ? null : note]);
    const group = buckets.get(key) ?? [];
    group.push(item);
    buckets.set(key, group);
  }
  return [...buckets.values()].filter(group => {
    if (group.length < 2) return false;
    const firstMetadata = metadata(group[0]);
    return group.every(item =>
      item.quantity != null && Number.isFinite(item.quantity) && item.quantity >= 0
      && (!item.food || Boolean(item.foodId && item.foodId === item.food.id))
      && (!item.unit || Boolean(item.unitId && item.unitId === item.unit.id))
      && !item.referencedRecipe
      && metadata(item) === firstMetadata
    ) && referenceTotals(group) !== null;
  });
}

export function countShoppingDuplicates(items: ShoppingListItem[]): number {
  return shoppingMergeGroups(items).reduce((total, group) => total + group.length - 1, 0);
}

export function applyShoppingChanges(
  items: ShoppingListItem[], changes: ShoppingListItemsCollection,
): ShoppingListItem[] {
  const removed = new Set(changes.deletedItems.map(item => item.id));
  const current = new Map(items.filter(item => !removed.has(item.id)).map(item => [item.id, item]));
  for (const item of [...changes.updatedItems, ...changes.createdItems]) current.set(item.id, item);
  return [...current.values()];
}

function acknowledgedMerge(
  group: ShoppingListItem[], source: ShoppingListItem, changes: ShoppingListItemsCollection,
): boolean {
  if (changes.createdItems.length !== 0 || changes.updatedItems.length !== 1 || changes.deletedItems.length !== 1) return false;
  const updated = changes.updatedItems[0];
  const deleted = changes.deletedItems[0];
  const target = group.find(item => item.id === updated.id && item.id !== source.id);
  if (!target || deleted.id !== source.id || updated.checked || metadata(updated) !== metadata(target)) return false;
  const expectedQuantity = (source.quantity ?? 0) + (target.quantity ?? 0);
  if (updated.quantity == null || Math.abs(updated.quantity - expectedQuantity) > 1e-8) return false;
  return referenceTotals([source, target]) === referenceTotals([updated]);
}

/**
 * Mealie 3.17 PUT already combines quantities/references and removes the source.
 * Send each original item once; never pre-sum or issue additional DELETE calls.
 * An unconfirmed response stops the sequence and must not be retried blindly.
 */
export async function mergeShoppingDuplicates(
  initialItems: ShoppingListItem[], transport: ShoppingMergeTransport,
): Promise<ShoppingMergeResult> {
  let items = initialItems;
  let removedCount = 0;
  for (;;) {
    const group = shoppingMergeGroups(items)[0];
    if (!group) return { items, removedCount };
    const source = group[0];
    try {
      const changes = await transport.update(source);
      if (!acknowledgedMerge(group, source, changes)) throw new ShoppingMergeError(removedCount);
      items = applyShoppingChanges(items, changes);
      removedCount += 1;
    } catch {
      // A network failure may occur after the server committed. No automatic
      // retry, rollback or follow-up mutation is safe without reconciliation.
      throw new ShoppingMergeError(removedCount);
    }
  }
}

export function shoppingMergeBlockKey(serverUrl: string, listId: string): string {
  // Lists are shared household resources: all accounts on this origin must see
  // the same unresolved operation. Preserve subpaths for distinct deployments.
  return `mealie_go.shopping_merge_pending:${encodeURIComponent(serverUrl.replace(/\/+$/, ''))}:${encodeURIComponent(listId)}`;
}
