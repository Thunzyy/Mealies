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

export const shoppingTripEvents = [
  'shoppingItemAssigned', 'shoppingItemUnassigned', 'shoppingItemCollected', 'shoppingItemReturned',
] as const;

export function isShoppingTripEvent(kind: PushEventKind) {
  return shoppingTripEvents.some(event => event === kind);
}

// A new digest for each event. No raw assignee IDs in the outbox or relay payload.
export function tripRecipientInput(eventId: string, userId: string) {
  return JSON.stringify(['shopping-trip/v1', eventId, userId.toLowerCase()]);
}

export const pushGroups = {
  recipes: ['recipeCreated', 'recipeUpdated', 'recipeDeleted', 'recipeTimeline'],
  shopping: ['shoppingItemAdded', 'shoppingItemDeleted', ...shoppingTripEvents,
    'shoppingListCreated', 'shoppingListDeleted'],
  planning: ['mealCreated', 'mealUpdated', 'mealDeleted'],
  cookbooks: ['cookbookCreated', 'cookbookUpdated', 'cookbookDeleted'],
  household: ['memberJoined'],
} as const;

export const eventKind = z.enum([
  ...pushGroups.recipes, ...pushGroups.shopping, ...pushGroups.planning,
  ...pushGroups.cookbooks, ...pushGroups.household,
]);
export type PushEventKind = z.infer<typeof eventKind>;
export const pushGroup = z.enum(['recipes', 'shopping', 'planning', 'cookbooks', 'household']);
export const pushChannel = (group: string) => 'mealie-' + group;

export function groupForEvent(kind: PushEventKind | 'test') {
  for (const [group, kinds] of Object.entries(pushGroups)) {
    if (kinds.some(candidate => candidate === kind)) return group;
  }
  return 'test';
}
// Old installations and saved choices can still contain retired switches.
const retired = new Set([
  'shoppingItemUpdated', 'shoppingListUpdated',
  ...['category', 'tag', 'label'].flatMap(prefix => ['Created', 'Updated', 'Deleted'].map(action => prefix + action)),
]);
export const eventFlags = z.record(z.string(), z.boolean()).transform(flags =>
  Object.fromEntries(Object.entries(flags).filter(([kind]) => !retired.has(kind)))
).pipe(z.partialRecord(eventKind, z.boolean()));
export const defaultEventFlags: Readonly<z.infer<typeof eventFlags>> = {
  recipeCreated: true,
  shoppingItemAdded: true,
  shoppingItemDeleted: true,
  shoppingListCreated: true,
  shoppingListDeleted: true,
  mealCreated: true,
  mealDeleted: true,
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
  ['household', 'settings'],
]);

// Only single-line display labels may cross the relay boundary.
export function previewLabel(value: string | null | undefined): string | undefined {
  if (!value || /@|:\/\/|Bearer\s/i.test(value)) return;
  const text = value.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
  if (!text) return;
  const chars = Array.from(text);
  return chars.length > 64 ? chars.slice(0, 63).join('') + '…' : text;
}

const label = z.string().max(128).refine(value => previewLabel(value) === value);
export const pushPreview = z.strictObject({
  reassigned: z.literal(true).optional(),
  actor: label.optional(), assignee: label.optional(), name: label.optional(), list: label.optional(),
});
export type PushPreview = z.infer<typeof pushPreview>;

// Separate base64 thumbnails leave room for JSON and Unicode labels within the 96 KB request limit.
export const photoSide = 256;
export const maxPhotoCharacters = 64_000;
export const maxAvatarCharacters = 24_000;
export const clientEvent = z.strictObject({
  tripRecipients: z.array(z.string().regex(/^[a-f0-9]{64}$/)).min(1).max(64).optional(),
  avatar: z.base64().max(maxAvatarCharacters).optional(),
  photo: z.base64().max(maxPhotoCharacters).optional(),
  id: z.uuidv4(), kind: eventKind, target, preview: pushPreview.optional(), occurredAt: z.int().nonnegative(),
}).refine(event => event.target.screen === eventScreens.get(groupForEvent(event.kind)))
  .refine(event => isShoppingTripEvent(event.kind)
    ? event.tripRecipients !== undefined && event.target.screen === 'shopping' && !!event.target.listId
    : event.tripRecipients === undefined);
export type ClientEvent = z.infer<typeof clientEvent>;

export const relayMode = z.enum(['verified', 'open']);
export type RelayMode = z.infer<typeof relayMode>;
export const relayAvailability = z.object({ version: z.literal(1), available: z.boolean(), mode: relayMode.optional(), previews: z.boolean().optional(), photos: z.boolean().optional(), portraits: z.boolean().optional() });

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
