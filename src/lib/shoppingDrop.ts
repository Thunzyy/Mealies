import type { ShoppingListItem } from '../types';
import { buildShoppingAssignmentMutation, readShoppingCollaboration, type ShoppingActor } from './shoppingCollaboration';
import type { ShoppingModeGroup } from './shoppingMode';

/** Who gets an item dropped on a group: its person, or nobody for "unclaimed"; undefined when the group takes no drop. */
export function dropAssignee(group: ShoppingModeGroup, currentUserId: string): string | null | undefined {
  if (group.kind === 'mine') return currentUserId;
  if (group.kind === 'other') return group.actor.id;
  if (group.kind === 'unclaimed') return null;
  return undefined;
}

/** A group takes a drop only for someone this account may assign to (the Assign dialog's people), or Unclaimed.
 * Until the household is read, only the user and Unclaimed are offered. */
export function canDropOn(group: ShoppingModeGroup, currentUserId: string, assignableIds: ReadonlySet<string> | null): boolean {
  const assignee = dropAssignee(group, currentUserId);
  if (assignee === undefined) return false;
  if (assignee === null || assignee === currentUserId) return true;
  return assignableIds?.has(assignee) ?? false;
}

/** A selected row carries the whole selection with it; any other row moves alone. */
export function itemsToDrop(item: ShoppingListItem, selected: readonly ShoppingListItem[]): ShoppingListItem[] {
  return selected.some(entry => entry.id === item.id) ? [...selected] : [item];
}

/** False when every item already belongs to that person: the drop then writes nothing. */
export function movesSomething(items: readonly ShoppingListItem[], assigneeId: string | null): boolean {
  return items.some(item => (readShoppingCollaboration(item).assignedTo?.id ?? null) !== assigneeId);
}

/** The list as it will be once the pending drops are written: each moved item already shows its new person. */
export function withPendingMoves(items: ShoppingListItem[], moves: ReadonlyMap<string, ShoppingActor | null>): ShoppingListItem[] {
  if (moves.size === 0) return items;
  return items.map(item => {
    const assignee = moves.get(item.id);
    return assignee === undefined ? item : buildShoppingAssignmentMutation(item, assignee);
  });
}
