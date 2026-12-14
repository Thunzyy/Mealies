import { z } from 'zod';
import type { UserProfile } from '../../types';

export const recipeDefaultFlags = ['recipePublic', 'recipeShowNutrition', 'recipeShowAssets', 'recipeLandscapeView', 'recipeDisableComments'] as const;
export const householdFlags = ['privateHousehold', 'lockRecipeEditsFromOtherHouseholds', 'showAnnouncements', ...recipeDefaultFlags] as const;
export const permissionFlags = ['canManage', 'canOrganize', 'canInvite', 'canManageHousehold'] as const;
export const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
export const ruleDays = ['unset', ...dayNames] as const;
export const ruleMeals = ['unset', 'breakfast', 'lunch', 'dinner', 'side', 'snack', 'drink', 'dessert'] as const;

export const householdPreferences = z.looseObject({
  id: z.string(), privateHousehold: z.boolean(), lockRecipeEditsFromOtherHouseholds: z.boolean(), showAnnouncements: z.boolean(),
  firstDayOfWeek: z.number().int().min(0).max(6), recipePublic: z.boolean(), recipeShowNutrition: z.boolean(),
  recipeShowAssets: z.boolean(), recipeLandscapeView: z.boolean(), recipeDisableComments: z.boolean(),
});
export const groupPreferences = z.looseObject({ id: z.string(), groupId: z.string(), privateGroup: z.boolean(), showAnnouncements: z.boolean() });
export const householdMember = z.object({ id: z.string(), groupId: z.string(), householdId: z.string(), username: z.string().nullable(),
  fullName: z.string().nullable(), admin: z.boolean(), cacheKey: z.string().optional(),
  canManage: z.boolean(), canManageHousehold: z.boolean(), canInvite: z.boolean(), canOrganize: z.boolean() });
export const mealRule = z.object({ id: z.string(), groupId: z.string(), householdId: z.string(), day: z.enum(ruleDays),
  entryType: z.enum(ruleMeals), queryFilterString: z.string(), queryFilter: z.object({ parts: z.array(z.json()) }).nullish() });
export type HouseholdPreferences = z.infer<typeof householdPreferences>;
export type GroupPreferences = z.infer<typeof groupPreferences>;
export type HouseholdMember = z.infer<typeof householdMember>;
export type PermissionEdit = { original: HouseholdMember; draft: HouseholdMember };

export function adminMember(record: { username?: string | null; fullName?: string | null; cacheKey?: string | null }) {
  return householdMember.safeParse({
    ...record, username: record.username ?? null, fullName: record.fullName ?? null, cacheKey: record.cacheKey ?? undefined,
  }).data;
}

export function permissionsChanged({ original, draft }: PermissionEdit) {
  return permissionFlags.some(key => original[key] !== draft[key]);
}

export type MealRule = z.infer<typeof mealRule>;
export type RuleInput = Pick<MealRule, 'entryType' | 'day' | 'queryFilterString'>;

export function sameHousehold(actor: Pick<UserProfile, 'householdId' | 'groupId'>, target: Pick<HouseholdMember, 'householdId' | 'groupId'>) {
  return actor.householdId === target.householdId && actor.groupId === target.groupId;
}
type Rights = Pick<UserProfile, 'admin' | (typeof permissionFlags)[number]>;

/** Each member's rights show in the member list only to those who can change them, as in Mealie web. */
export function seesMemberPermissions(viewer: Rights) {
  return viewer.admin === true || viewer.canManage === true;
}

/** The signed-in account's own rights, shown on its own profile page. */
export function ownPermissions(user: Rights) {
  return permissionFlags.map(key => ({ key, enabled: user[key] === true }));
}

export function canEditMember(actor: UserProfile, member: HouseholdMember) {
  return (actor.admin === true || actor.canManage === true) && member.id !== actor.id && !member.admin && sameHousehold(actor, member);
}

// Both preferences and permissions are full replacements in Mealie. Merge just
// the edited keys into the current record and reject a conflicting remote edit.
export function mergeEdits<T, K extends keyof T>(fresh: T, opened: T, draft: T, keys: readonly K[]): T {
  const result = { ...fresh };
  for (const key of keys) {
    if (opened[key] === draft[key]) continue;
    if (fresh[key] !== opened[key] && fresh[key] !== draft[key]) throw new Error('Changed remotely');
    result[key] = draft[key];
  }
  return result;
}

export function permissionPayload(actor: UserProfile, fresh: HouseholdMember, opened: HouseholdMember, draft: HouseholdMember) {
  if (fresh.id !== opened.id || draft.id !== opened.id || !canEditMember(actor, fresh)) throw new Error('Member changed');
  const merged = mergeEdits(fresh, opened, draft, permissionFlags);
  return { userId: fresh.id, canInvite: merged.canInvite, canManage: merged.canManage,
    canOrganize: merged.canOrganize, canManageHousehold: merged.canManageHousehold };
}
