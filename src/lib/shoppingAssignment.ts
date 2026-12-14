import type { UserProfile, ShoppingListItem } from '../types';
import {
  actorFromUser, assignShoppingItem, ShoppingCollaborationError,
  type ShoppingActor, type ShoppingBatchClaimResult, type ShoppingCollaborationTransport,
} from './shoppingCollaboration';

type Member = Pick<UserProfile, 'id' | 'username' | 'fullName' | 'householdId' | 'groupId'>;
export interface ShoppingAssignmentTransport extends ShoppingCollaborationTransport {
  readMembers: () => Promise<{ items: Member[] }>;
}

/** The household endpoint supplies membership; reject contradictory scope metadata. */
export function shoppingAssignees(members: Member[], user: UserProfile): ShoppingActor[] {
  const actors = new Map<string, ShoppingActor>([[user.id, actorFromUser(user)]]);
  for (const member of members) {
    if (!member.id.trim() || actors.has(member.id)
      || (user.householdId && member.householdId && user.householdId !== member.householdId)
      || (user.groupId && member.groupId && user.groupId !== member.groupId)) continue;
    const name = member.fullName?.trim() || member.username.trim();
    if (name) actors.set(member.id, { id: member.id, name });
  }
  return [...actors.values()];
}

/** Explicit assignment, sequential acknowledgements, no automatic retry or inferred owner. */
export async function assignSelectedShoppingItems(
  snapshots: ShoppingListItem[], assigneeId: string | null, user: UserProfile,
  transport: ShoppingAssignmentTransport, isCurrent: () => boolean,
): Promise<ShoppingBatchClaimResult> {
  const items = [...new Map(snapshots.map(item => [item.id, item])).values()];
  const completedIds: string[] = [];
  let target: ShoppingActor | null = null;
  try {
    if (!isCurrent() || snapshots.some(item => item.shoppingListId !== snapshots[0].shoppingListId)) {
      throw new ShoppingCollaborationError('conflict');
    }
    if (!items.length) return { completedIds, remainingIds: [], error: null };
    if (assigneeId === user.id) target = actorFromUser(user);
    else if (assigneeId !== null) {
      const members = await transport.readMembers();
      target = shoppingAssignees(members.items, user).find(actor => actor.id === assigneeId) ?? null;
      if (!target) throw new ShoppingCollaborationError('conflict');
    }
    for (const item of items) {
      await assignShoppingItem(item, target, transport, isCurrent);
      completedIds.push(item.id);
    }
    return { completedIds, remainingIds: [], error: null };
  } catch (error) {
    return { completedIds, remainingIds: items.slice(completedIds.length).map(item => item.id),
      error: error instanceof Error ? error : new ShoppingCollaborationError('ambiguous') };
  }
}
