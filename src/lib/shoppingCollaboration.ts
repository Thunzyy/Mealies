import type { ShoppingListItem, ShoppingListItemsCollection, UserProfile } from '../types';
import { z, type JSONType } from 'zod';
import { applyShoppingChanges } from './shoppingMerge';

/** Mealie's extras column stores strings, so this value is JSON encoded once. */
export const SHOPPING_COLLABORATION_KEY = 'mealie_mobile_collaboration_v1';

export interface ShoppingActor {
  id: string;
  name: string;
}

export interface ShoppingCollaboration {
  version: 1;
  addedBy: ShoppingActor[];
  unknownHistory: boolean;
  assignedTo: ShoppingActor | null;
  checkedBy: ShoppingActor | null;
  checked: boolean;
}

export type ShoppingTripChange =
  | { action: 'assigned' | 'reassigned' | 'unassigned'; assignee: string }
  | { action: 'collected' | 'returned' };

export interface ShoppingCollaborationTransport {
  onTripChange?: (item: ShoppingListItem, change: ShoppingTripChange, memberIds: string[]) => void;
  readList: (listId: string) => Promise<{ listItems: ShoppingListItem[] }>;
  update: (item: ShoppingListItem) => Promise<ShoppingListItemsCollection>;
}

export class ShoppingCollaborationError extends Error {
  constructor(readonly code: 'conflict' | 'missing' | 'merge-risk' | 'ambiguous') {
    super({
      conflict: 'La liste a changé. Vérifiez son état avant de recommencer.',
      missing: 'Cet article n’est plus disponible dans cette liste.',
      'merge-risk': 'Des doublons empêchent une attribution fiable. Vérifiez-les dans Mealie.',
      ambiguous: 'La modification n’est pas confirmée. Vérifiez la liste avant de recommencer.',
    }[code]);
    this.name = 'ShoppingCollaborationError';
  }
}

/** The addition already succeeded: callers must never suggest adding it again. */
export class ShoppingAttributionError extends Error {
  readonly creationApplied = true;

  constructor(readonly completedCount: number) {
    super('Les articles ont été ajoutés, mais leur attribution n’est pas entièrement confirmée. Ne les ajoutez pas de nouveau.');
    this.name = 'ShoppingAttributionError';
  }
}

const actorSchema = z.strictObject({
  id: z.string().refine(value => Boolean(value.trim())),
  name: z.string().refine(value => Boolean(value.trim())),
});
const collaborationSchema = z.strictObject({
  version: z.literal(1), addedBy: z.array(actorSchema), unknownHistory: z.boolean(),
  assignedTo: actorSchema.nullable(), checkedBy: actorSchema.nullable(), checked: z.boolean(),
}).refine(value => new Set(value.addedBy.map(actor => actor.id)).size === value.addedBy.length
  && (value.checked || value.checkedBy === null));

function storedCollaboration(item: ShoppingListItem): ShoppingCollaboration | null {
  const raw = z.string().safeParse(item.extras?.[SHOPPING_COLLABORATION_KEY]);
  if (!raw.success) return null;
  try {
    const parsed = collaborationSchema.safeParse(JSON.parse(raw.data));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** An absent history is selectable; an unknown format must never be overwritten as unclaimed. */
export function canReadShoppingChoice(item: ShoppingListItem): boolean {
  return !Object.hasOwn(item.extras ?? {}, SHOPPING_COLLABORATION_KEY) || storedCollaboration(item) !== null;
}

function isShoppingItemUnclaimed(item: ShoppingListItem): boolean {
  return !item.checked && canReadShoppingChoice(item) && readShoppingCollaboration(item).assignedTo === null;
}

/** Not yet in the cart and readable: it can be assigned, or reassigned to someone else. */
export function isShoppingItemAssignable(item: ShoppingListItem): boolean {
  return !item.checked && canReadShoppingChoice(item);
}

export function actorFromUser(user: Pick<UserProfile, 'id' | 'username' | 'fullName'>): ShoppingActor {
  const actor = { id: user.id, name: user.fullName?.trim() || user.username.trim() };
  return actorSchema.parse(actor);
}

/** Invalid/legacy extras never become claims about the author or collector. */
export function readShoppingCollaboration(item: ShoppingListItem): ShoppingCollaboration {
  const stored = storedCollaboration(item);
  if (!stored) return {
    version: 1, addedBy: [], unknownHistory: true, assignedTo: null, checkedBy: null, checked: item.checked,
  };
  return {
    ...stored,
    // Mealie does not expose an atomic item revision/CAS token. Binding to the
    // state hides stale collector names after web changes that we can observe;
    // an uncheck/recheck round trip elsewhere remains unobservable.
    checked: item.checked,
    checkedBy: item.checked && stored.checked === item.checked ? stored.checkedBy : null,
  };
}

function withCollaboration(item: ShoppingListItem, collaboration: ShoppingCollaboration): ShoppingListItem {
  return { ...item, extras: { ...item.extras, [SHOPPING_COLLABORATION_KEY]: JSON.stringify(collaboration) } };
}

/** Only use for an explicitly new item; a POST may otherwise merge into history. */
export function buildShoppingAddedExtras(
  actor: ShoppingActor, extras: ShoppingListItem['extras'] = {},
): NonNullable<ShoppingListItem['extras']> {
  actorSchema.parse(actor);
  return {
    ...extras,
    [SHOPPING_COLLABORATION_KEY]: JSON.stringify({
      version: 1, addedBy: [actor], unknownHistory: false, assignedTo: null, checkedBy: null, checked: false,
    } satisfies ShoppingCollaboration),
  };
}

export function buildShoppingCheckedMutation(
  freshItem: ShoppingListItem, actor: ShoppingActor, checked: boolean,
): ShoppingListItem {
  actorSchema.parse(actor);
  return withCollaboration({ ...freshItem, checked }, {
    ...readShoppingCollaboration(freshItem), checked, checkedBy: checked ? actor : null,
  });
}

export function buildShoppingAssignmentMutation(
  freshItem: ShoppingListItem, assignedTo: ShoppingActor | null,
): ShoppingListItem {
  actorSchema.nullable().parse(assignedTo);
  return withCollaboration(freshItem, { ...readShoppingCollaboration(freshItem), assignedTo });
}

function sameActor(left: ShoppingActor | null, right: ShoppingActor | null): boolean {
  return left?.id === right?.id;
}

function itemFromList(items: ShoppingListItem[], snapshot: ShoppingListItem): ShoppingListItem {
  const item = items.find(value => value.id === snapshot.id && value.shoppingListId === snapshot.shoppingListId);
  if (!item) throw new ShoppingCollaborationError('missing');
  return item;
}

function guardAutomaticMerge(item: ShoppingListItem, items: ShoppingListItem[]): void {
  if (item.checked) return;
  const food = item.foodId ?? item.food?.id ?? null;
  const note = item.note ?? '';
  if (items.some(other => {
    if (other.id === item.id || other.shoppingListId !== item.shoppingListId || other.checked) return false;
    const otherFood = other.foodId ?? other.food?.id ?? null;
    return food ? food === otherFood : !otherFood && Boolean(note.trim()) && other.note === note;
  })) throw new ShoppingCollaborationError('merge-risk');
}

function sameReferences(left: ShoppingListItem, right: ShoppingListItem): boolean {
  const normalize = (item: ShoppingListItem) => [...item.recipeReferences ?? []]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(ref => [ref.id, ref.shoppingListItemId, ref.recipeId, ref.recipeQuantity, ref.recipeScale, ref.recipeNote]);
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
}

function canonicalJson(value: JSONType | undefined): string {
  const array = z.array(z.json()).safeParse(value);
  if (array.success) return `[${array.data.map(canonicalJson).join(',')}]`;
  const object = z.record(z.string(), z.json()).safeParse(value);
  if (object.success) return `{${Object.keys(object.data).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(object.data[key])}`).join(',')}}`;
  return JSON.stringify(value) ?? 'undefined';
}

/** A different target in Mealie's write collection can be an automatic merge. */
function acknowledgedItemWrite(payload: ShoppingListItem, changes: ShoppingListItemsCollection): boolean {
  if (changes.createdItems.length || changes.deletedItems.length || changes.updatedItems.length !== 1) return false;
  const item = changes.updatedItems[0];
  return item.id === payload.id && item.shoppingListId === payload.shoppingListId
    && item.checked === payload.checked && item.quantity === payload.quantity
    && item.note === payload.note && item.foodId === payload.foodId && item.unitId === payload.unitId
    && item.labelId === payload.labelId && canonicalJson(item.extras) === canonicalJson(payload.extras)
    // Mealie intentionally removes recipe references when marking an item as
    // collected. Do not fabricate or restore those references after its write.
    && (sameReferences(item, payload) || (payload.checked && !item.recipeReferences?.length));
}

/** Apply the acknowledged row to the fresh list before choosing participants.
 * Checked articles still belong to their assignees until checkout removes them. */
function tripMembers(items: ShoppingListItem[], updated: ShoppingListItem) {
  const members = new Set<string>();
  for (const row of items) {
    if (row.shoppingListId !== updated.shoppingListId) continue;
    const owner = readShoppingCollaboration(row.id === updated.id ? updated : row).assignedTo;
    if (owner && z.uuid().safeParse(owner.id).success) members.add(owner.id);
  }
  return [...members];
}

async function writeFresh(
  payload: ShoppingListItem, items: ShoppingListItem[], transport: ShoppingCollaborationTransport,
  change?: ShoppingTripChange,
): Promise<ShoppingListItemsCollection> {
  guardAutomaticMerge(payload, items);
  let changes: ShoppingListItemsCollection;
  try {
    changes = await transport.update(payload);
  } catch {
    // A timeout can follow a committed write. Never replay it automatically.
    throw new ShoppingCollaborationError('ambiguous');
  }
  if (!acknowledgedItemWrite(payload, changes)) throw new ShoppingCollaborationError('ambiguous');
  if (change && transport.onTripChange) {
    try { transport.onTripChange(payload, change, tripMembers(items, payload)); }
    catch { /* Notification failures must not turn a confirmed write into a failed one. */ }
  }
  return changes;
}

export interface ShoppingCheckedOptions {
  requireAssignment?: boolean;
  isCurrent?: () => boolean;
}

/** Set an explicit UI intention; a stale tap must never toggle a newer state. */
export async function updateShoppingChecked(
  snapshot: ShoppingListItem, actor: ShoppingActor, checked: boolean, transport: ShoppingCollaborationTransport,
  options: ShoppingCheckedOptions = {},
): Promise<ShoppingListItemsCollection> {
  const isCurrent = options.isCurrent ?? (() => true);
  if (!isCurrent()) throw new ShoppingCollaborationError('conflict');
  const { listItems } = await transport.readList(snapshot.shoppingListId);
  const fresh = itemFromList(listItems, snapshot);
  if (!isCurrent() || fresh.checked !== snapshot.checked) throw new ShoppingCollaborationError('conflict');
  if (checked && options.requireAssignment) {
    const expected = readShoppingCollaboration(snapshot).assignedTo;
    if (!canReadShoppingChoice(snapshot) || !canReadShoppingChoice(fresh) || !expected
      || !sameActor(expected, readShoppingCollaboration(fresh).assignedTo)) {
      throw new ShoppingCollaborationError('conflict');
    }
  }
  if (fresh.checked === checked) return { createdItems: [], updatedItems: [fresh], deletedItems: [] };
  return writeFresh(buildShoppingCheckedMutation(fresh, actor, checked), listItems, transport,
    { action: checked ? 'collected' : 'returned' });
}

/** Preserve concurrent non-quantity edits, but never apply an old amount to a changed product or unit. */
export async function updateShoppingQuantity(
  snapshot: ShoppingListItem, quantity: number | undefined, transport: ShoppingCollaborationTransport,
  isCurrent: () => boolean = () => true,
): Promise<ShoppingListItemsCollection> {
  const nextQuantity = quantity ?? 0;
  if (!Number.isFinite(nextQuantity) || nextQuantity < 0) throw new Error('Invalid shopping quantity');
  if (!isCurrent()) throw new ShoppingCollaborationError('conflict');
  const { listItems } = await transport.readList(snapshot.shoppingListId);
  const fresh = itemFromList(listItems, snapshot);
  const foodIdentity = (item: ShoppingListItem) => item.foodId ?? item.food?.id ?? item.food?.name ?? null;
  const unitIdentity = (item: ShoppingListItem) => item.unitId ?? item.unit?.id ?? item.unit?.name ?? null;
  if (!isCurrent() || (fresh.quantity ?? 0) !== (snapshot.quantity ?? 0)
    || foodIdentity(fresh) !== foodIdentity(snapshot) || unitIdentity(fresh) !== unitIdentity(snapshot)
    || (!foodIdentity(fresh) && fresh.note !== snapshot.note)) {
    throw new ShoppingCollaborationError('conflict');
  }
  if ((fresh.quantity ?? 0) === nextQuantity) return { createdItems: [], updatedItems: [fresh], deletedItems: [] };
  // Mealie only rebuilds its formatted label when display is empty.
  return writeFresh({ ...fresh, quantity: nextQuantity, display: '' }, listItems, transport);
}

function assignmentChange(previous: ShoppingActor | null, next: ShoppingActor | null): ShoppingTripChange | undefined {
  if (previous?.id === next?.id) return;
  if (next) return { action: previous ? 'reassigned' : 'assigned', assignee: next.name };
  if (previous) return { action: 'unassigned', assignee: previous.name };
}

export async function assignShoppingItem(
  snapshot: ShoppingListItem, assignedTo: ShoppingActor | null, transport: ShoppingCollaborationTransport,
  isCurrent: () => boolean = () => true,
): Promise<ShoppingListItemsCollection> {
  actorSchema.nullable().parse(assignedTo);
  if (!isCurrent() || !canReadShoppingChoice(snapshot) || snapshot.checked) throw new ShoppingCollaborationError('conflict');
  const { listItems } = await transport.readList(snapshot.shoppingListId);
  const fresh = itemFromList(listItems, snapshot);
  if (!isCurrent() || !canReadShoppingChoice(fresh) || fresh.checked
    || !sameActor(readShoppingCollaboration(fresh).assignedTo, readShoppingCollaboration(snapshot).assignedTo)) {
    throw new ShoppingCollaborationError('conflict');
  }
  if (sameActor(readShoppingCollaboration(fresh).assignedTo, assignedTo)) {
    return { createdItems: [], updatedItems: [fresh], deletedItems: [] };
  }
  return writeFresh(buildShoppingAssignmentMutation(fresh, assignedTo), listItems, transport,
    assignmentChange(readShoppingCollaboration(fresh).assignedTo, assignedTo));
}

/** Self-selection only. Re-reading detects intervening choices; Mealie has no atomic claim API. */
export async function claimShoppingItem(
  snapshot: ShoppingListItem, actor: ShoppingActor, claimed: boolean, transport: ShoppingCollaborationTransport,
  isCurrent: () => boolean = () => true,
): Promise<ShoppingListItemsCollection> {
  actorSchema.parse(actor);
  const expected = readShoppingCollaboration(snapshot).assignedTo;
  if (!isCurrent() || !canReadShoppingChoice(snapshot) || snapshot.checked || (expected && expected.id !== actor.id)) {
    throw new ShoppingCollaborationError('conflict');
  }
  const { listItems } = await transport.readList(snapshot.shoppingListId);
  const fresh = itemFromList(listItems, snapshot);
  const current = readShoppingCollaboration(fresh).assignedTo;
  if (!isCurrent() || !canReadShoppingChoice(fresh) || fresh.checked || !sameActor(current, expected) || (current && current.id !== actor.id)) {
    throw new ShoppingCollaborationError('conflict');
  }
  const next = claimed ? actor : null;
  if (sameActor(current, next)) {
    return { createdItems: [], updatedItems: [fresh], deletedItems: [] };
  }
  return writeFresh(buildShoppingAssignmentMutation(fresh, next), listItems, transport,
    assignmentChange(current, next));
}

export interface ShoppingBatchClaimResult {
  completedIds: string[];
  remainingIds: string[];
  error: Error | null;
}

/** A batch is sequential, not transactional. Keep every acknowledged success before stopping. */
export async function claimSelectedShoppingItems(
  snapshots: ShoppingListItem[], actor: ShoppingActor, transport: ShoppingCollaborationTransport,
  isCurrent: () => boolean = () => true,
): Promise<ShoppingBatchClaimResult> {
  actorSchema.parse(actor);
  const items = [...new Map(snapshots.map(item => [item.id, item])).values()];
  const completedIds: string[] = [];
  if (snapshots.some(item => item.shoppingListId !== snapshots[0].shoppingListId)) {
    return { completedIds, remainingIds: items.map(item => item.id), error: new ShoppingCollaborationError('conflict') };
  }
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    try {
      if (!isCurrent() || !isShoppingItemUnclaimed(item)) throw new ShoppingCollaborationError('conflict');
      await claimShoppingItem(item, actor, true, transport, isCurrent);
      completedIds.push(item.id);
    } catch (error) {
      return {
        completedIds, remainingIds: items.slice(index).map(item => item.id),
        error: error instanceof Error ? error : new ShoppingCollaborationError('ambiguous'),
      };
    }
  }
  return { completedIds, remainingIds: [], error: null };
}

function additionChanged(before: ShoppingListItem | undefined, after: ShoppingListItem): boolean {
  if (!before) return true;
  if (after.quantity != null && before.quantity != null && after.quantity > before.quantity) return true;
  const previous = new Map((before.recipeReferences ?? []).map(ref => [ref.id, ref]));
  return (after.recipeReferences ?? []).some(ref => {
    const old = previous.get(ref.id);
    return !old || ref.recipeQuantity > old.recipeQuantity || (ref.recipeScale ?? 1) > (old.recipeScale ?? 1);
  });
}

function requestedRecipeIncreased(
  before: ShoppingListItem | undefined, after: ShoppingListItem, recipeIds: Set<string>,
): boolean {
  const totals = (item: ShoppingListItem | undefined) => {
    const result = new Map<string, { scale: number; quantity: number }>();
    for (const ref of item?.recipeReferences ?? []) {
      if (!recipeIds.has(ref.recipeId)) continue;
      const current = result.get(ref.recipeId) ?? { scale: 0, quantity: 0 };
      result.set(ref.recipeId, {
        scale: current.scale + (ref.recipeScale ?? 1),
        quantity: current.quantity + ref.recipeQuantity * (ref.recipeScale ?? 1),
      });
    }
    return result;
  };
  const previous = totals(before);
  return [...totals(after)].some(([id, total]) => {
    const old = previous.get(id);
    return !old || total.scale > old.scale || total.quantity > old.quantity;
  });
}

function contributors(...groups: ShoppingActor[][]): ShoppingActor[] {
  const actors = new Map<string, ShoppingActor>();
  for (const group of groups) for (const actor of group) actors.set(actor.id, actor);
  return [...actors.values()];
}

/**
 * Attribution follows an acknowledged addition, so failure here is partial
 * success. Recipe additions are scoped to requested recipe-reference increases;
 * unrelated changes in the returned full list are excluded.
 * Every PUT uses a fresh item without resending old quantities or references.
 */
export async function recordShoppingAdditions(
  beforeItems: ShoppingListItem[], acknowledgedCandidateItems: ShoppingListItem[], actor: ShoppingActor,
  transport: ShoppingCollaborationTransport,
  options: { recipeIds?: string[]; createdItemIds?: string[] } = {},
): Promise<{ items: ShoppingListItem[]; attributedCount: number }> {
  const beforeById = new Map(beforeItems.map(item => [item.id, item]));
  const recipeIds = options.recipeIds ? new Set(options.recipeIds) : null;
  const candidates = acknowledgedCandidateItems.filter(item => recipeIds
    ? requestedRecipeIncreased(beforeById.get(item.id), item, recipeIds)
    : additionChanged(beforeById.get(item.id), item));
  let attributedCount = 0;
  let items = acknowledgedCandidateItems;
  try {
    for (const candidate of candidates) {
      const { listItems } = await transport.readList(candidate.shoppingListId);
      const fresh = itemFromList(listItems, candidate);
      const before = beforeById.get(candidate.id);
      const current = readShoppingCollaboration(fresh);
      const previous = before ? readShoppingCollaboration(before) : null;
      const payload = withCollaboration(fresh, {
        ...current,
        addedBy: contributors(previous?.addedBy ?? [], current.addedBy, [actor]),
        unknownHistory: previous
          ? previous.unknownHistory || current.unknownHistory
          : storedCollaboration(fresh)?.unknownHistory ?? !options.createdItemIds?.includes(candidate.id),
      });
      const changes = await writeFresh(payload, listItems, transport);
      items = applyShoppingChanges(listItems, changes);
      attributedCount++;
    }
    return { items, attributedCount };
  } catch {
    throw new ShoppingAttributionError(attributedCount);
  }
}
