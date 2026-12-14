import { api, MealieHttpError, type ShoppingRequestScope } from '../mealieApi';
import { mergeMemberAccount, validateMemberAccount, type MemberAccountInput } from '../memberProfile';
import { adminMember, permissionFlags, permissionPayload, type PermissionEdit } from './householdModels';
import type { UserProfile } from '../../types';

export type MemberAccountErrorCode = 'invalid' | 'forbidden' | 'scope' | 'conflict' | 'duplicate' | 'external' | 'password' | 'unavailable';

/** Only fixed messages leave this boundary: server replies may echo the submitted password. */
export class MemberAccountError extends Error {
  constructor(readonly code: MemberAccountErrorCode) {
    super('Member account update failed: ' + code);
    this.name = 'MemberAccountError';
  }
}

type Opened = Pick<MemberAccountInput, 'fullName' | 'username' | 'email'>;

/**
 * An administrator edits another account of the same household: name, username and
 * email through Mealie's administrator route, then, when one is entered, a new password
 * by issuing and redeeming a reset token. Fields edited elsewhere meanwhile are not overwritten.
 */
export async function saveMemberAccount(
  memberId: string, opened: Opened, draft: MemberAccountInput, actor: UserProfile, scope: ShoppingRequestScope, permissions?: PermissionEdit,
) {
  const parsed = validateMemberAccount(draft);
  if (!parsed.success) throw new MemberAccountError('invalid');
  if (!actor.admin || memberId === actor.id) throw new MemberAccountError('forbidden');
  let self: UserProfile;
  try { self = await api.getSelf(scope); } catch { throw new MemberAccountError('scope'); }
  if (!self.admin) throw new MemberAccountError('forbidden');
  if (self.id !== actor.id || !scope.isCurrent()) throw new MemberAccountError('scope');
  let target;
  try { target = await api.adminGetUser(memberId, scope); } catch { throw new MemberAccountError('unavailable'); }
  if (target.id !== memberId || target.groupId !== self.groupId || target.householdId !== self.householdId) {
    throw new MemberAccountError('scope');
  }
  let merged;
  try { merged = mergeMemberAccount(target, opened, parsed.data); } catch { throw new MemberAccountError('conflict'); }
  // The account PUT carries all four flags. Keep remote edits to every untouched field.
  if (permissions) {
    const current = adminMember(target);
    if (!current || !self.groupId || !self.householdId || current.admin ||
        actor.groupId !== self.groupId || actor.householdId !== self.householdId) throw new MemberAccountError('forbidden');
    const { userId: _id, ...flags } = permissionPayload(self, current, permissions.original, permissions.draft);
    merged = { ...merged, ...flags };
  }
  let saved = target;
  const fieldsChanged = (['fullName', 'username', 'email'] as const).some(key => (merged[key] ?? '') !== (target[key] ?? ''));
  if (fieldsChanged || permissions) {
    if (!scope.isCurrent()) throw new MemberAccountError('scope');
    try { saved = await api.adminUpdateUser(merged, scope); }
    catch (error) {
      if (error instanceof MealieHttpError && error.status === 409) throw new MemberAccountError('duplicate');
      if (error instanceof MealieHttpError && (error.status === 401 || error.status === 403)) throw new MemberAccountError('forbidden');
      throw new MemberAccountError('unavailable');
    }
  }
  if (permissions && (saved.id !== memberId || saved.groupId !== self.groupId || saved.householdId !== self.householdId ||
      permissionFlags.some(key => saved[key] !== merged[key]))) throw new MemberAccountError('unavailable');
  if (parsed.data.password) {
    // LDAP and OIDC accounts sign in elsewhere; Mealie refuses to reset their password.
    if (saved.authMethod && saved.authMethod.toLowerCase() !== 'mealie') throw new MemberAccountError('external');
    if (!scope.isCurrent()) throw new MemberAccountError('scope');
    try { await api.adminSetPassword(saved.email, parsed.data.password, scope); }
    catch { throw new MemberAccountError('password'); }
  }
  return saved;
}
