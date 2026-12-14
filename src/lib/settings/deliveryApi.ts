import { z } from 'zod';
import type { ShoppingRequestScope } from '../mealieApi';
import type { UserProfile } from '../../types';
import { settingsDelete, settingsRead, settingsVoid, settingsWrite } from './client';
import { notifierPayload, notifierSchema, webhookPayload, webhookSchema, type DeliveryDraft, type DeliveryItem, type DeliveryKind } from './delivery';

type Owner = Pick<UserProfile, 'id' | 'householdId' | 'groupId' | 'advanced'>;

const paths = {
  webhooks: '/api/households/webhooks',
  notifications: '/api/households/events/notifications',
};
function checkOwner<T extends DeliveryItem>(item: T, user: Owner, expectedId?: string): T {
  if (user.advanced !== true || user.householdId !== item.householdId || user.groupId !== item.groupId
    || (expectedId && expectedId !== item.id)) throw new Error('Unexpected delivery configuration');
  return item;
}

export async function listDelivery(kind: DeliveryKind, user: Owner, scope: ShoppingRequestScope): Promise<DeliveryItem[]> {
  if (!user.advanced) throw new Error('Advanced settings are disabled');
  const url = paths[kind] + '?perPage=-1';
  const page = kind === 'webhooks'
    ? await settingsRead(z.object({ items: z.array(webhookSchema) }), url, scope)
    : await settingsRead(z.object({ items: z.array(notifierSchema) }), url, scope);
  return page.items.map(item => checkOwner(item, user));
}

export async function saveDelivery(kind: DeliveryKind, draft: DeliveryDraft, original: DeliveryItem | undefined, user: Owner, scope: ShoppingRequestScope) {
  if (!user.advanced || !user.householdId || !user.groupId) throw new Error('Advanced settings are unavailable');
  if (!original) {
    const created = kind === 'webhooks'
      ? await settingsWrite(webhookSchema, paths.webhooks, 'POST', webhookPayload(draft), scope)
      : await settingsWrite(notifierSchema, paths.notifications, 'POST', { name: draft.name.trim(), appriseUrl: draft.destination.trim() }, scope);
    return checkOwner(created, user);
  }
  checkOwner(original, user);
  if (original.kind !== kind) throw new Error('Unexpected delivery configuration');
  const url = paths[kind] + '/' + encodeURIComponent(original.id);
  if (original.kind === 'webhooks') {
    const latest = checkOwner(await settingsRead(webhookSchema, url, scope), user, original.id);
    return checkOwner(await settingsWrite(webhookSchema, url, 'PUT', webhookPayload(draft, original, latest), scope), user, original.id);
  }
  const latest = checkOwner(await settingsRead(notifierSchema, url, scope), user, original.id);
  return checkOwner(await settingsWrite(notifierSchema, url, 'PUT', notifierPayload(draft, original, latest), scope), user, original.id);
}

export function deleteDelivery(item: DeliveryItem, user: Owner, scope: ShoppingRequestScope) {
  checkOwner(item, user);
  return settingsDelete(paths[item.kind] + '/' + encodeURIComponent(item.id), scope);
}
export function testDelivery(item: DeliveryItem, user: Owner, scope: ShoppingRequestScope) {
  checkOwner(item, user);
  return settingsVoid(paths[item.kind] + '/' + encodeURIComponent(item.id) + '/test', 'POST', {}, scope);
}
