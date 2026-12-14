import { z } from 'zod';
import { readShoppingCollaboration } from './shoppingCollaboration';
import type { ShoppingListItem } from '../types';

/** A household account as the member pages show it. */
export interface MemberSummary {
  id: string;
  username: string;
  fullName?: string | null;
  email?: string | null;
  admin?: boolean;
  cacheKey?: string | null;
}

export function memberDisplayName(member: Pick<MemberSummary, 'fullName' | 'username' | 'id'>) {
  return member.fullName?.trim() || member.username.trim() || member.id;
}

/** Mealie's profile photo route; the cache key changes when the photo does. */
export function memberAvatarUrl(serverUrl: string, member: Pick<MemberSummary, 'id' | 'cacheKey'>) {
  return serverUrl.replace(/\/+$/, '') + '/api/media/users/' + encodeURIComponent(member.id)
    + '/profile.webp?cacheKey=' + encodeURIComponent(member.cacheKey ?? '');
}

export interface ShoppingAddition {
  id: string;
  label: string;
  listName: string;
  createdAt?: string;
  /** What the item's photo is looked up from: its food, or its note. */
  source: Pick<ShoppingListItem, 'food' | 'note'>;
}

const itemLabel = (item: ShoppingListItem) =>
  (item.display || item.food?.name || item.note || '').trim();

/**
 * Items the member put on a shopping list, newest first. Only the author recorded by
 * this app counts: Mealie itself does not store who added an item, so items added
 * elsewhere are never attributed to anyone.
 */
export function recentShoppingAdditions(
  lists: { name: string; listItems: ShoppingListItem[] }[], userId: string, limit = 5,
): ShoppingAddition[] {
  const time = (value?: string) => { const at = value ? Date.parse(value) : NaN; return Number.isFinite(at) ? at : 0; };
  return lists.flatMap(list => list.listItems
    .filter(item => readShoppingCollaboration(item).addedBy.some(actor => actor.id === userId))
    .map(item => ({ id: item.id, label: itemLabel(item), listName: list.name, createdAt: item.createdAt, source: { food: item.food, note: item.note } })))
    .filter(item => item.label)
    .sort((a, b) => time(b.createdAt) - time(a.createdAt))
    .slice(0, limit);
}

export const memberAccountSchema = z.strictObject({
  fullName: z.string().trim().min(1),
  username: z.string().trim().min(1),
  email: z.string().trim().pipe(z.email()),
  /** Empty keeps the current password. */
  password: z.string().refine(value => value === '' || (value.length >= 8 && value.trim().length > 0)),
});
export type MemberAccountInput = z.infer<typeof memberAccountSchema>;

export function validateMemberAccount(input: MemberAccountInput) {
  return memberAccountSchema.safeParse(input);
}

type AccountFields = Pick<MemberAccountInput, 'fullName' | 'username' | 'email'>;
const accountKeys = ['fullName', 'username', 'email'] as const;

/**
 * Writes the edited name, username and email into the account just read from Mealie,
 * leaving every other field as the server has it. A field changed by someone else since
 * the form opened, and also edited here, is a conflict rather than a silent overwrite.
 */
export function mergeMemberAccount<T extends { fullName?: string | null; username?: string | null; email: string }>(
  fresh: T, opened: AccountFields, draft: AccountFields,
): T {
  const edits: Partial<AccountFields> = {};
  for (const key of accountKeys) {
    const edited = draft[key].trim();
    if (edited === opened[key].trim()) continue;
    const current = (fresh[key] ?? '').trim();
    if (current !== opened[key].trim() && current !== edited) throw new Error('Changed remotely');
    edits[key] = edited;
  }
  return { ...fresh, ...edits };
}

export function accountEdited(opened: AccountFields, draft: MemberAccountInput) {
  return draft.password !== '' || accountKeys.some(key => draft[key].trim() !== opened[key].trim());
}
