import { z } from 'zod';

export type DeliveryKind = 'webhooks' | 'notifications';
const identity = {
  id: z.string().min(1), groupId: z.string().min(1), householdId: z.string().min(1),
  name: z.string(), enabled: z.boolean(),
};
export const webhookSchema = z.object({ ...identity, url: z.string(), webhookType: z.literal('mealplan'),
  scheduledTime: z.string().refine(value => isLocalTime(value.slice(0, 5))) })
  .transform(item => ({ ...item, kind: 'webhooks' as const }));
// The server intentionally omits the Apprise destination from all responses.
export const notifierSchema = z.object({ ...identity, options: z.object({ id: z.string() }).catchall(z.boolean())
  .transform(({ id: _optionsId, ...flags }) => flags) }).transform(item => ({ ...item, kind: 'notifications' as const }));
export type Webhook = z.infer<typeof webhookSchema>;
export type Notifier = z.infer<typeof notifierSchema>;
export type DeliveryItem = Webhook | Notifier;
export type EventFlags = Record<string, boolean>;

export const eventGroups = [
  ['recipes', ['recipeCreated', 'recipeUpdated', 'recipeDeleted']],
  ['users', ['userSignup']],
  ['planning', ['mealplanEntryCreated', 'mealplanEntryUpdated', 'mealplanEntryDeleted']],
  ['shopping', ['shoppingListCreated', 'shoppingListUpdated', 'shoppingListDeleted']],
  ['cookbooks', ['cookbookCreated', 'cookbookUpdated', 'cookbookDeleted']],
  ['tags', ['tagCreated', 'tagUpdated', 'tagDeleted']],
  ['categories', ['categoryCreated', 'categoryUpdated', 'categoryDeleted']],
  ['labels', ['labelCreated', 'labelUpdated', 'labelDeleted']],
] as const;

export function isLocalTime(value: string) {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function shiftTime(time: string, offsetMinutes: number) {
  if (!isLocalTime(time)) throw new Error('Invalid time');
  const [hours, minutes] = time.split(':').map(Number);
  const shifted = (60 * hours + minutes + offsetMinutes + 1440) % 1440;
  return String(Math.floor(shifted / 60)).padStart(2, '0') + ':' + String(shifted % 60).padStart(2, '0');
}
export const toLocalTime = (utc: string, offset = new Date().getTimezoneOffset()) => shiftTime(utc.slice(0, 5), -offset);
export const toUtcTime = (local: string, offset = new Date().getTimezoneOffset()) => shiftTime(local, offset);

export interface DeliveryDraft {
  name: string;
  destination: string;
  enabled: boolean;
  time: string;
  options: EventFlags;
}
export function editDelivery(item?: DeliveryItem, offset = new Date().getTimezoneOffset()): DeliveryDraft {
  return {
    name: item?.name ?? '', enabled: item?.enabled ?? true,
    destination: item?.kind === 'webhooks' ? item.url : '',
    time: toLocalTime(item?.kind === 'webhooks' ? item.scheduledTime : '00:00', offset),
    options: item?.kind === 'notifications' ? { ...item.options } : {},
  };
}

// A webhook PUT replaces all its fields. Keep concurrent changes and the
// original server precision when the user edited an unrelated field.
export function webhookPayload(draft: DeliveryDraft, original?: Webhook, latest?: Webhook, offset = new Date().getTimezoneOffset()) {
  return {
    webhookType: 'mealplan',
    name: latest && draft.name === original?.name ? latest.name : draft.name.trim(),
    enabled: latest && draft.enabled === original?.enabled ? latest.enabled : draft.enabled,
    url: latest && draft.destination === original?.url ? latest.url : draft.destination.trim(),
    scheduledTime: original && latest && draft.time === toLocalTime(original.scheduledTime, offset)
      ? latest.scheduledTime : toUtcTime(draft.time, offset),
  };
}
export function notifierPayload(draft: DeliveryDraft, original: Notifier, latest: Notifier) {
  const options = { ...latest.options };
  for (const [, keys] of eventGroups) {
    for (const key of keys) {
      if (Boolean(draft.options[key]) !== Boolean(original.options[key])) options[key] = draft.options[key];
    }
  }
  return {
    id: latest.id, groupId: latest.groupId, householdId: latest.householdId,
    name: draft.name === original.name ? latest.name : draft.name.trim(),
    enabled: draft.enabled === original.enabled ? latest.enabled : draft.enabled, options,
    // None preserves the secret in Mealie 3.17; an empty string erases it.
    appriseUrl: draft.destination.trim() || null,
  };
}
