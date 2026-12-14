import { z } from 'zod';
import type { UserProfile } from '../../types';
import { api, type ShoppingRequestScope } from '../mealieApi';
import { settingsRead, settingsWrite, settingsDelete } from './client';
import {
  adminMember, groupPreferences, householdFlags, householdMember, householdPreferences, mealRule, mergeEdits, permissionFlags, permissionPayload,
  sameHousehold, type GroupPreferences, type HouseholdMember, type HouseholdPreferences, type MealRule, type RuleInput,
} from './householdModels';

const householdPath = '/api/households/preferences';
const groupPath = '/api/groups/preferences';
const membersPath = '/api/households/members';
const rulesPath = '/api/households/mealplans/rules';

async function checkActor(actor: UserProfile, scope: ShoppingRequestScope) {
  const fresh = await api.getSelf(scope);
  if (fresh.id !== actor.id || !fresh.groupId || !fresh.householdId ||
      fresh.householdId !== actor.householdId || fresh.groupId !== actor.groupId || !scope.isCurrent()) throw new Error('Account changed');
  return fresh;
}
export const loadHouseholdPreferences = (scope: ShoppingRequestScope) => settingsRead(householdPreferences, householdPath, scope);
export const loadGroupPreferences = (scope: ShoppingRequestScope) => settingsRead(groupPreferences, groupPath, scope);

export async function saveHouseholdPreferences(opened: HouseholdPreferences, draft: HouseholdPreferences, actor: UserProfile, scope: ShoppingRequestScope) {
  const user = await checkActor(actor, scope);
  if (!user.canManageHousehold) throw new Error('Permission changed');
  const fresh = await loadHouseholdPreferences(scope);
  if (fresh.id !== opened.id) throw new Error('Household changed');
  const { id: _readOnlyId, ...payload } = mergeEdits(fresh, opened, draft, [...householdFlags, 'firstDayOfWeek']);
  return settingsWrite(householdPreferences, householdPath, 'PUT', payload, scope);
}
export async function saveGroupPreferences(opened: GroupPreferences, draft: GroupPreferences, actor: UserProfile, scope: ShoppingRequestScope) {
  const user = await checkActor(actor, scope);
  if (!user.canManage) throw new Error('Permission changed');
  const fresh = await loadGroupPreferences(scope);
  if (fresh.id !== opened.id || fresh.groupId !== user.groupId) throw new Error('Group changed');
  const { groupId: _group, id: _readOnlyId, ...payload } = mergeEdits(fresh, opened, draft, ['privateGroup', 'showAnnouncements']);
  return settingsWrite(groupPreferences, groupPath, 'PUT', payload, scope);
}
export async function loadMembers(actor: Pick<UserProfile, 'householdId' | 'groupId'>, scope: ShoppingRequestScope) {
  const { items } = await settingsRead(z.object({ items: z.array(householdMember) }), membersPath + '?perPage=-1', scope);
  return items.filter(member => sameHousehold(actor, member));
}
export async function savePermissions(opened: HouseholdMember, draft: HouseholdMember, actor: UserProfile, scope: ShoppingRequestScope) {
  const user = await checkActor(actor, scope);
  if (user.admin && actor.admin) {
    // Mealie administrator accounts need not also have group management enabled.
    // The admin API replaces the record, so merge only changed flags into a fresh copy.
    const account = await api.adminGetUser(opened.id, scope);
    const member = adminMember(account);
    if (!member) throw new Error('Missing permissions');
    const { userId, ...flags } = permissionPayload(user, member, opened, draft);
    if (!scope.isCurrent()) throw new Error('Account changed');
    const saved = adminMember(await api.adminUpdateUser({ ...account, ...flags }, scope));
    if (!saved || saved.id !== userId || !sameHousehold(user, saved) || permissionFlags.some(key => saved[key] !== flags[key])) {
      throw new Error('Permissions not confirmed');
    }
    return saved;
  }
  if (!user.canManage || !actor.canManage) throw new Error('Permission changed');
  const fresh = (await loadMembers(user, scope)).find(member => member.id === opened.id);
  if (!fresh) throw new Error('Member moved');
  return settingsWrite(householdMember, '/api/households/permissions', 'PUT', permissionPayload(user, fresh, opened, draft), scope);
}
/** Deletes the Mealie account: its lists, meal plans, comments and timeline go with it; its recipes stay. */
export async function deleteMember(member: HouseholdMember, actor: UserProfile, scope: ShoppingRequestScope) {
  const user = await checkActor(actor, scope);
  if (!user.admin || member.id === user.id) throw new Error('Permission changed');
  if (!(await loadMembers(user, scope)).some(fresh => fresh.id === member.id)) throw new Error('Member moved');
  if (!scope.isCurrent()) throw new Error('Account changed');
  await settingsDelete('/api/admin/users/' + encodeURIComponent(member.id), scope);
}
export async function loadMealRules(actor: Pick<UserProfile, 'householdId' | 'groupId'>, scope: ShoppingRequestScope) {
  const { items } = await settingsRead(z.object({ items: z.array(mealRule) }), rulesPath + '?perPage=-1', scope);
  return items.filter(rule => sameHousehold(actor, rule));
}
async function checkRule(actor: UserProfile, rule: MealRule, scope: ShoppingRequestScope) {
  const path = rulesPath + '/' + encodeURIComponent(rule.id);
  const fresh = await settingsRead(mealRule, path, scope);
  if (fresh.id !== rule.id || !sameHousehold(actor, fresh) || fresh.day !== rule.day ||
      fresh.entryType !== rule.entryType || fresh.queryFilterString !== rule.queryFilterString) throw new Error('Rule changed');
  return path;
}
export async function saveMealRule(actor: UserProfile, rule: MealRule | null, input: RuleInput, scope: ShoppingRequestScope) {
  if (!input.queryFilterString.trim()) throw new Error('Missing filter');
  const user = await checkActor(actor, scope);
  const path = rule ? await checkRule(user, rule, scope) : rulesPath;
  return settingsWrite(mealRule, path, rule ? 'PUT' : 'POST', input, scope);
}
export async function removeMealRule(actor: UserProfile, rule: MealRule, scope: ShoppingRequestScope) {
  const user = await checkActor(actor, scope);
  return settingsDelete(await checkRule(user, rule, scope), scope);
}
