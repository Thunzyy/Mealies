import type { ShoppingRequestScope } from '../mealieApi';
import type { UserProfile } from '../../types';
import { itemName } from './dataCatalog';
import { listCatalog } from './dataCatalogApi';
import { listDelivery } from './deliveryApi';
import { loadGroupPreferences, loadHouseholdPreferences, loadMealRules, loadMembers } from './householdAdmin';
import type { WarmStep } from './warmSessionCache';

/**
 * The settings pages this account can open, each with the very read and cache name its page uses
 * (`useHouseholdResource`, `DataCatalog`, `DeliverySettings`), so a warmed page reads identically.
 */
export function settingsWarmSteps(user: UserProfile, scope: ShoppingRequestScope): WarmStep[] {
  const { id, groupId, householdId, advanced } = user;
  const named = async (kind: 'tools' | 'foods') => (await listCatalog(kind, scope)).map(row => ({ id: row.id, name: itemName(row) }));
  const steps: (WarmStep | false | undefined)[] = [
    { name: 'members', load: () => loadMembers({ groupId, householdId }, scope) },
    user.canManageHousehold && { name: 'householdPreferences', load: () => loadHouseholdPreferences(scope) },
    user.canManageHousehold && { name: 'mealRules', load: () => loadMealRules({ groupId, householdId }, scope) },
    user.canManage && { name: 'groupPreferences', load: () => loadGroupPreferences(scope) },
    { name: 'catalog:categories', load: async () => ({ rows: await listCatalog('categories', scope), labels: [] }) },
    { name: 'catalog:tags', load: async () => ({ rows: await listCatalog('tags', scope), labels: [] }) },
    { name: 'tools', load: () => named('tools') },
    { name: 'foods', load: () => named('foods') },
    advanced && { name: 'delivery:webhooks', load: () => listDelivery('webhooks', { id, householdId, groupId, advanced }, scope) },
  ];
  return steps.filter((step): step is WarmStep => Boolean(step));
}
