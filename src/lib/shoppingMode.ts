import type { ShoppingLabel, ShoppingListItem } from '../types';
import { canReadShoppingChoice, readShoppingCollaboration, type ShoppingActor } from './shoppingCollaboration';
import { groupShoppingItems } from './shoppingPresentation';

interface ShoppingModeContents {
  key: string;
  count: number;
  sections: ReturnType<typeof groupShoppingItems>;
}

export type ShoppingModeGroup = ShoppingModeContents & (
  | { kind: 'mine' | 'unclaimed' | 'unavailable' | 'cart' }
  | { kind: 'other'; actor: ShoppingActor }
);

/** Responsibility uses account IDs; a cart item belongs to the cart regardless of its claim. */
export function groupShoppingModeItems(
  items: ShoppingListItem[], labels: ShoppingLabel[], currentActorId: string,
): ShoppingModeGroup[] {
  const mine: ShoppingListItem[] = [];
  const unclaimed: ShoppingListItem[] = [];
  const unavailable: ShoppingListItem[] = [];
  const cart: ShoppingListItem[] = [];
  const others = new Map<string, { actor: ShoppingActor; items: ShoppingListItem[] }>();
  for (const item of items) {
    if (item.checked) { cart.push(item); continue; }
    if (!canReadShoppingChoice(item)) { unavailable.push(item); continue; }
    const actor = readShoppingCollaboration(item).assignedTo;
    if (!actor) { unclaimed.push(item); continue; }
    if (actor.id === currentActorId) { mine.push(item); continue; }
    const existing = others.get(actor.id);
    if (existing) existing.items.push(item);
    else others.set(actor.id, { actor, items: [item] });
  }

  const groups: ShoppingModeGroup[] = [
    { kind: 'mine', key: 'mine', count: mine.length, sections: groupShoppingItems(mine, labels) },
    { kind: 'unclaimed', key: 'unclaimed', count: unclaimed.length, sections: groupShoppingItems(unclaimed, labels) },
    ...[...others.values()].map(({ actor, items: assigned }) => ({
      kind: 'other', key: `other:${actor.id}`, actor, count: assigned.length, sections: groupShoppingItems(assigned, labels),
    } satisfies ShoppingModeGroup)),
    { kind: 'unavailable', key: 'unavailable', count: unavailable.length, sections: groupShoppingItems(unavailable, labels) },
    { kind: 'cart', key: 'cart', count: cart.length, sections: groupShoppingItems(cart, labels) },
  ];
  return groups.filter(group => group.count > 0);
}

/** Finish only the items in the cart at the tap, still checked in this list on reread.
 * A concurrent addition or a row returned to the list must survive checkout. */
export async function finishShoppingList(
  listId: string,
  snapshot: readonly ShoppingListItem[],
  read: () => Promise<readonly ShoppingListItem[]>,
  remove: (id: string) => Promise<void>,
  isCurrent: () => boolean,
) {
  const inCart = (row: ShoppingListItem) => row.checked && row.shoppingListId === listId;
  const ids = new Set(snapshot.filter(inCart).map(row => row.id));
  if (!ids.size || !isCurrent()) return;
  const fresh = await read();
  for (const row of fresh) {
    if (!isCurrent()) return;
    if (inCart(row) && ids.delete(row.id)) await remove(row.id);
  }
}
