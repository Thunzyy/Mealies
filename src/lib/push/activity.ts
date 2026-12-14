import { z } from 'zod';
import { slug, target, type ClientEvent, type PushEventKind, type PushTarget } from './contract';

type Activity = Pick<ClientEvent, 'kind' | 'target'>;
type WriteIdentity = { serverUrl: string; token: string };
export type ActivityHint = PushTarget | false;
type WriteObserver = (identity: WriteIdentity, activities: Activity[], result: WriteOutcome) => void;

let observer: WriteObserver | undefined;
export function observeMealieWrites(next: WriteObserver) {
  observer = next;
  return () => { if (observer === next) observer = undefined; };
}

const uuid = z.uuid();
const record = z.object({
  id: z.unknown().optional(), slug: z.unknown().optional(), date: z.unknown().optional(),
  groupId: z.string().nullish(), householdId: z.string().nullish(),
  createdItems: z.unknown().optional(), updatedItems: z.unknown().optional(), deletedItems: z.unknown().optional(),
});
const writeOutcome = z.union([record, record.array(), z.string(), z.null(), z.undefined()]);
type WriteOutcome = z.infer<typeof writeOutcome>;
const itemChanges = z.object({
  createdItems: z.array(z.object({ shoppingListId: uuid })),
  updatedItems: z.array(z.object({ shoppingListId: uuid })),
  deletedItems: z.array(z.object({ shoppingListId: uuid })),
});
const organizers = [
  [/^\/api\/organizers\/categories(?:\/[^/]+)?$/, ['categoryCreated', 'categoryUpdated', 'categoryDeleted']],
  [/^\/api\/organizers\/tags(?:\/[^/]+)?$/, ['tagCreated', 'tagUpdated', 'tagDeleted']],
  [/^\/api\/groups\/labels(?:\/[^/]+)?$/, ['labelCreated', 'labelUpdated', 'labelDeleted']],
] as const;
const kindIndex = new Map([['POST', 0], ['PUT', 1], ['PATCH', 1], ['DELETE', 2]]);

function checkedActivity(kind: PushEventKind, destination: PushTarget): Activity[] {
  const parsed = target.safeParse(destination);
  return parsed.success ? [{ kind, target: parsed.data }] : [];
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
  for (const [pattern, kinds] of organizers) {
    if (pattern.test(route)) return checkedActivity(kinds[index], { screen: 'settings' });
  }

  if (index === 0 && ['/api/recipes', '/api/recipes/create/url', '/api/recipes/create/url/stream',
    '/api/recipes/create/image'].includes(route)) {
    return checkedActivity('recipeCreated', { screen: 'recipes', slug: slug.safeParse(result).data });
  }
  const recipe = /^\/api\/recipes\/([^/]+)$/.exec(route);
  if (recipe && index > 0) return checkedActivity(index === 1 ? 'recipeUpdated' : 'recipeDeleted',
    { screen: 'recipes', slug: index === 1 ? slug.safeParse(value?.slug).data ?? decodeSlug(recipe[1]) : undefined });
  if (route === '/api/recipes/timeline/events') return checkedActivity('recipeTimeline', { screen: 'recipes' });

  if (/^\/api\/households\/shopping\/items(?:\/[^/]+)?$/.test(route)) {
    if (index === 2) return checkedActivity('shoppingItemDeleted', hint ?? { screen: 'shopping' });
    const changes = itemChanges.safeParse(result);
    if (!changes.success) return [];
    return (['createdItems', 'updatedItems', 'deletedItems'] as const).flatMap((key, operation) =>
      [...new Set(changes.data[key].map(item => item.shoppingListId))].flatMap(listId => checkedActivity(
        (['shoppingItemAdded', 'shoppingItemUpdated', 'shoppingItemDeleted'] as const)[operation],
        { screen: 'shopping', listId },
      )));
  }
  const list = /^\/api\/households\/shopping\/lists(?:\/([^/]+))?$/.exec(route);
  if (list) return checkedActivity((['shoppingListCreated', 'shoppingListUpdated', 'shoppingListDeleted'] as const)[index],
    { screen: 'shopping', listId: index === 2 ? undefined : id ?? uuid.safeParse(list[1]).data });
  const recipeList = /^\/api\/households\/shopping\/lists\/([^/]+)\/recipe(\/[^/]+\/delete)?$/.exec(route);
  if (recipeList && index === 0) return checkedActivity(recipeList[2] ? 'shoppingItemUpdated' : 'shoppingItemAdded',
    { screen: 'shopping', listId: uuid.safeParse(recipeList[1]).data });

  if (/^\/api\/households\/mealplans(?:\/\d+)?$/.test(route)) {
    const date = z.iso.date().safeParse(value?.date).data ?? (hint?.screen === 'planning' ? hint.date : undefined);
    return date ? checkedActivity((['mealCreated', 'mealUpdated', 'mealDeleted'] as const)[index],
      { screen: 'planning', date }) : [];
  }
  const cookbook = /^\/api\/households\/cookbooks(?:\/([^/]+))?$/.exec(route);
  if (cookbook) return checkedActivity((['cookbookCreated', 'cookbookUpdated', 'cookbookDeleted'] as const)[index],
    { screen: 'cookbooks', cookbookId: index === 2 ? undefined : id ?? uuid.safeParse(cookbook[1]).data });
  return index === 0 && route === '/api/admin/users' ? checkedActivity('memberJoined', { screen: 'settings' }) : [];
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
