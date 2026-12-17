import { z } from 'zod';
import type { ShoppingListItem } from '../../types';
import type { ShoppingTripChange } from '../shoppingCollaboration';
import type { ShoppingRequestScope } from '../mealieApi';
import { previewLabel, slug, target, type ClientEvent, type PushEventKind, type PushTarget } from './contract';

// Local lookup only. Do not copy these identifiers into a relay event.
export type Activity = Pick<ClientEvent, 'kind' | 'target' | 'preview' | 'photo' | 'avatar'> & { recipeId?: string; tripMemberIds?: string[] };
type WriteIdentity = { serverUrl: string; token: string };
export type ActivityHint = (PushTarget & { name?: string; list?: string; recipeIds?: string[]; recipeId?: string; photo?: string; avatar?: string }) | false;
type WriteObserver = (identity: WriteIdentity, activities: Activity[], result: WriteOutcome) => void;

let observer: WriteObserver | undefined;
type RemovalCapture = (recipeId: string) => Promise<{ scope: ShoppingRequestScope; photo?: string; avatar?: string }>;
let capture: RemovalCapture | undefined;

export function observeMealieWrites(next: WriteObserver, beforeRemoval?: RemovalCapture) {
  observer = next;
  capture = beforeRemoval;
  return () => {
    if (observer === next) { observer = undefined; capture = undefined; }
  };
}

export function prepareRecipeRemoval(recipeId?: string) {
  return recipeId && capture ? capture(recipeId) : undefined;
}

const uuid = z.uuid();
const record = z.object({
  id: z.unknown().optional(), slug: z.unknown().optional(), date: z.unknown().optional(),
  groupId: z.string().nullish(), householdId: z.string().nullish(),
  createdItems: z.unknown().optional(), updatedItems: z.unknown().optional(),
  name: z.string().nullish(), title: z.string().nullish(), fullName: z.string().nullish(), username: z.string().nullish(),
  recipeId: z.string().nullish(), recipe: z.unknown().optional(), recipeReferences: z.unknown().optional(),
});
const writeOutcome = z.union([record, record.array(), z.string(), z.null(), z.undefined()]);
type WriteOutcome = z.infer<typeof writeOutcome>;
const named = z.object({ name: z.string(), id: z.string().nullish() });
const item = z.object({
  shoppingListId: uuid, food: named.nullish(), note: z.string().nullish(), display: z.string().nullish(),
});

export function itemName(value: { food?: { name: string } | null; note?: string | null; display?: string | null }) {
  return value.food?.name || value.note || value.display || undefined;
}

function summary(names: (string | undefined)[]) {
  const labels = names.map(previewLabel).filter(Boolean);
  return labels.length > 3 ? labels.slice(0, 3).join(', ') + ' +' + (labels.length - 3) : labels.join(', ');
}

const kindIndex = new Map([['POST', 0], ['PUT', 1], ['PATCH', 1], ['DELETE', 2]]);

function checkedActivity(kind: PushEventKind, destination: PushTarget, name?: string | null, list?: string | null, recipeId?: string | null): Activity[] {
  const parsed = target.safeParse(destination);
  if (!parsed.success) return [];
  const activity: Activity = { kind, target: parsed.data, preview: { name: previewLabel(name), list: previewLabel(list) } };
  if (recipeId) activity.recipeId = recipeId;
  return [activity];
}

const tripKinds = {
  assigned: 'shoppingItemAssigned', reassigned: 'shoppingItemAssigned', unassigned: 'shoppingItemUnassigned',
  collected: 'shoppingItemCollected', returned: 'shoppingItemReturned',
} satisfies Record<ShoppingTripChange['action'], PushEventKind>;

// Generic PUTs also cover quantity and attribution. Only notify after the collaboration
// layer verifies that Mealie acknowledged this exact change to this item.
export function reportShoppingTripChange(identity: WriteIdentity, item: ShoppingListItem, change: ShoppingTripChange,
  memberIds: string[], list?: string) {
  if (!observer || !memberIds.length) return;
  const [activity] = checkedActivity(tripKinds[change.action], { screen: 'shopping', listId: item.shoppingListId }, itemName(item), list);
  if (!activity) return;
  if ('assignee' in change) {
    activity.preview = { ...activity.preview, assignee: previewLabel(change.assignee) };
    if (change.action === 'reassigned') activity.preview.reassigned = true;
  }
  observer(identity, [{ ...activity, tripMemberIds: memberIds }], undefined);
}

function decodeSlug(value: string) {
  try { return slug.safeParse(decodeURIComponent(value)).data; }
  catch { return undefined; }
}

export function activitiesForWrite(path: string, method: string | undefined, result: WriteOutcome, hint?: ActivityHint): Activity[] {
  if (!method || hint === false) return [];
  const index = kindIndex.get(method.toUpperCase());
  if (index === undefined) return [];
  const route = path.split('?')[0];
  const value = record.safeParse(result).data;
  const id = uuid.safeParse(value?.id).data;
  const linked = named.safeParse(value?.recipe).data;
  const recipeName = linked?.name;
  const linkedId = linked?.id || value?.recipeId || hint?.recipeId;

  if (index === 0 && ['/api/recipes', '/api/recipes/create/url', '/api/recipes/create/url/stream',
    '/api/recipes/create/image'].includes(route)) {
    return checkedActivity('recipeCreated', { screen: 'recipes', slug: slug.safeParse(result).data }, hint?.name);
  }
  const recipe = /^\/api\/recipes\/([^/]+)$/.exec(route);
  if (recipe && index === 2 && (hint?.photo || hint?.avatar)) {
    return [{ kind: 'recipeDeleted', target: { screen: 'recipes' }, photo: hint.photo, avatar: hint.avatar,
      preview: { name: previewLabel(hint.name) } }];
  }
  if (recipe && index > 0) return checkedActivity(index === 1 ? 'recipeUpdated' : 'recipeDeleted',
    { screen: 'recipes', slug: index === 1 ? slug.safeParse(value?.slug).data ?? decodeSlug(recipe[1]) : undefined }, value?.name ?? hint?.name, undefined, id ?? hint?.recipeId);
  if (route === '/api/recipes/timeline/events') return checkedActivity('recipeTimeline', { screen: 'recipes' }, recipeName ?? hint?.name, undefined, linkedId);

  if (/^\/api\/households\/shopping\/items(?:\/[^/]+)?$/.test(route)) {
    if (index === 1) return [];
    if (index === 2) return checkedActivity('shoppingItemDeleted', hint ?? { screen: 'shopping' }, hint?.name, hint?.list);
    // POST may merge an addition into an existing row. Never emit a second event for attribution PUTs.
    const created = item.array().safeParse(value?.createdItems).data ?? [];
    const additions = created.length ? created : item.array().safeParse(value?.updatedItems).data ?? [];
    return [...new Set(additions.map(row => row.shoppingListId))].flatMap(listId => {
      if (hint?.screen === 'shopping' && hint.listId !== listId) return [];
      const names = additions.filter(row => row.shoppingListId === listId).map(itemName);
      return checkedActivity('shoppingItemAdded', { screen: 'shopping', listId }, summary(names) || hint?.name, hint?.list);
    });
  }
  const list = /^\/api\/households\/shopping\/lists(?:\/([^/]+))?$/.exec(route);
  if (list && index !== 1) return checkedActivity(index === 0 ? 'shoppingListCreated' : 'shoppingListDeleted',
    { screen: 'shopping', listId: index === 2 ? undefined : id }, value?.name ?? hint?.name);
  const recipeList = /^\/api\/households\/shopping\/lists\/([^/]+)\/recipe(\/[^/]+\/delete)?$/.exec(route);
  if (recipeList && index === 0) {
    const references = z.array(z.object({ recipeId: z.string(), recipe: named })).safeParse(value?.recipeReferences).data;
    const names = references?.filter(ref => hint?.recipeIds?.includes(ref.recipeId)).map(ref => ref.recipe.name);
    return checkedActivity(recipeList[2] ? 'shoppingItemDeleted' : 'shoppingItemAdded',
      { screen: 'shopping', listId: uuid.safeParse(recipeList[1]).data }, hint?.name || summary(names ?? []), value?.name,
      hint?.recipeIds?.[0] ?? hint?.recipeId);
  }

  if (/^\/api\/households\/mealplans(?:\/\d+)?$/.test(route)) {
    const date = z.iso.date().safeParse(value?.date).data ?? (hint?.screen === 'planning' ? hint.date : undefined);
    return date ? checkedActivity((['mealCreated', 'mealUpdated', 'mealDeleted'] as const)[index],
      { screen: 'planning', date }, recipeName || value?.title || hint?.name, undefined, linkedId) : [];
  }
  const cookbook = /^\/api\/households\/cookbooks(?:\/([^/]+))?$/.exec(route);
  if (cookbook) return checkedActivity((['cookbookCreated', 'cookbookUpdated', 'cookbookDeleted'] as const)[index],
    { screen: 'cookbooks', cookbookId: index === 2 ? undefined : id ?? uuid.safeParse(cookbook[1]).data }, value?.name ?? hint?.name);
  return index === 0 && route === '/api/admin/users' ? checkedActivity('memberJoined', { screen: 'settings' },
    previewLabel(value?.fullName) ?? value?.username) : [];
}

export function reportMealieWrite<T>(identity: WriteIdentity, path: string, method: string | undefined, value: T,
  hint?: ActivityHint) {
  if (!observer || !method || hint === false) return;
  try {
    const result = writeOutcome.safeParse(value).data;
    const activities = activitiesForWrite(path, method, result, hint);
    if (activities.length) observer(identity, activities, result);
  } catch { /* Notification delivery is independent from the confirmed write. */ }
}
