import { z } from 'zod';

export const pushPath = '/api/mobile-push/v1';
export const installationHeader = 'X-Mealie-Push-Key';
export const instanceHeader = 'X-Mealie-Instance';
/** Two opaque channel parts derived on the phone and the sender's user ID. */
export const groupHeader = 'X-Mealie-Group';
export const householdHeader = 'X-Mealie-Household';
export const userHeader = 'X-Mealie-User';
export const mobileEventLifetime = 15 * 60_000;

export function installationIdentity(secret: string, instance?: string) {
  return instance ? JSON.stringify([instance, secret]) : secret;
}

export function pushServerUrl(value: string, httpsOnly = false): string | undefined {
  if (value.length > 512 || /[\s\\?#]/.test(value) || !/^https?:\/\//i.test(value)) return;
  try {
    const url = new URL(value);
    if (!url.hostname || url.username || url.password
        || (url.protocol !== 'https:' && (httpsOnly || url.protocol !== 'http:'))) return;
    return url.href.replace(/\/+$/, '');
  } catch { return undefined; }
}

export const pushGroups = {
  recipes: ['recipeCreated', 'recipeUpdated', 'recipeDeleted', 'recipeTimeline'],
  shopping: ['shoppingItemAdded', 'shoppingItemUpdated', 'shoppingItemDeleted',
    'shoppingListCreated', 'shoppingListUpdated', 'shoppingListDeleted'],
  planning: ['mealCreated', 'mealUpdated', 'mealDeleted'],
  cookbooks: ['cookbookCreated', 'cookbookUpdated', 'cookbookDeleted'],
  organization: ['categoryCreated', 'categoryUpdated', 'categoryDeleted',
    'tagCreated', 'tagUpdated', 'tagDeleted', 'labelCreated', 'labelUpdated', 'labelDeleted'],
  household: ['memberJoined'],
} as const;

export const eventKind = z.enum([
  ...pushGroups.recipes, ...pushGroups.shopping, ...pushGroups.planning,
  ...pushGroups.cookbooks, ...pushGroups.organization, ...pushGroups.household,
]);
export type PushEventKind = z.infer<typeof eventKind>;
export const pushGroup = z.enum(['recipes', 'shopping', 'planning', 'cookbooks', 'organization', 'household']);
export const pushChannel = (group: string) => 'mealie-' + group;

export function groupForEvent(kind: PushEventKind | 'test') {
  for (const [group, kinds] of Object.entries(pushGroups)) {
    if (kinds.some(candidate => candidate === kind)) return group;
  }
  return 'test';
}
export const eventFlags = z.partialRecord(eventKind, z.boolean());
export const defaultEventFlags: Readonly<z.infer<typeof eventFlags>> = {
  recipeCreated: true,
  shoppingItemAdded: true,
};

export const language = z.enum(['fr', 'en', 'de', 'es', 'pt']);
export type PushLanguage = z.infer<typeof language>;
export const slug = z.string().min(1).max(250).regex(/^[\p{L}\p{M}\p{N}_-]+$/u);
export const target = z.discriminatedUnion('screen', [
  z.object({ screen: z.literal('recipes'), slug: slug.optional() }),
  z.object({ screen: z.literal('shopping'), listId: z.uuid().optional() }),
  z.object({ screen: z.literal('planning'), date: z.iso.date() }),
  z.object({ screen: z.literal('cookbooks'), cookbookId: z.uuid().optional() }),
  z.object({ screen: z.literal('settings') }),
]);
export type PushTarget = z.infer<typeof target>;

const eventScreens = new Map([
  ['recipes', 'recipes'], ['shopping', 'shopping'], ['planning', 'planning'], ['cookbooks', 'cookbooks'],
  ['organization', 'settings'], ['household', 'settings'],
]);

export const clientEvent = z.strictObject({
  id: z.uuidv4(), kind: eventKind, target, occurredAt: z.int().nonnegative(),
}).refine(event => event.target.screen === eventScreens.get(groupForEvent(event.kind)));
export type ClientEvent = z.infer<typeof clientEvent>;

export const relayMode = z.enum(['verified', 'open']);
export type RelayMode = z.infer<typeof relayMode>;
export const relayAvailability = z.object({ version: z.literal(1), available: z.boolean(), mode: relayMode.optional() });

const installationId = z.string().regex(/^[a-f0-9]{64}$/);
export const notificationData = z.object({
  source: z.literal('mealie-mobile-push'),
  version: z.literal(1),
  installation: installationId,
  message: z.uuid(),
});

export const pushStatus = z.object({
  version: z.literal(1),
  available: z.boolean(),
  householdManager: z.boolean(),
  installation: z.object({
    id: installationId,
    enabled: z.boolean(),
    events: eventFlags,
  }).nullable(),
});
export type PushStatus = z.infer<typeof pushStatus>;

export const enrollment = z.strictObject({
  token: z.string().max(128).regex(/^(?:Expo|Exponent)PushToken\[[a-zA-Z0-9_-]+\]$/),
  language,
  activate: z.boolean(),
  events: eventFlags.optional(),
});
export const preferenceChange = z.union([
  z.strictObject({ enabled: z.literal(false) }),
  z.strictObject({ kind: eventKind, enabled: z.boolean() }),
  z.strictObject({ kinds: z.array(eventKind).min(1).max(eventKind.options.length), enabled: z.boolean() }),
]);
export type PushPreferenceChange = z.infer<typeof preferenceChange>;
