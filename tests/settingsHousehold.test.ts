import assert from 'node:assert/strict';
import test from 'node:test';
import { blankRule, compileRules, operatorsFor, readRules } from '../src/lib/cookbookRules';
import { canEditMember, groupPreferences, householdFlags, householdMember, householdPreferences, mealRule, mergeEdits, permissionPayload } from '../src/lib/settings/householdModels';
import type { UserProfile } from '../src/types';

const actor: UserProfile = {
  id: 'manager', username: 'manager', groupId: 'group', householdId: 'house', canManage: true,
  group: 'Group', groupSlug: 'group', household: 'Home', admin: false,
};
const target = householdMember.parse({
  id: 'member', username: 'member', fullName: null, groupId: 'group', householdId: 'house', admin: false,
  canManage: false, canManageHousehold: true, canInvite: false, canOrganize: true,
});

test('permission changes require group management and a different non-admin member in the same household', () => {
  assert.ok(canEditMember(actor, target));
  for (const member of [{ ...target, id: actor.id }, { ...target, admin: true }, { ...target, groupId: 'other' }, { ...target, householdId: 'other' }]) {
    assert.equal(canEditMember(actor, member), false);
    assert.throws(() => permissionPayload(actor, member, member, { ...member, canManage: true }));
  }
  assert.equal(canEditMember({ ...actor, canManage: false, canManageHousehold: true }, target), false);
  assert.throws(() => permissionPayload(actor, target, target, { ...target, id: 'swapped' }));
});

test('permission updates send all four flags and preserve changes another manager made elsewhere', () => {
  assert.deepEqual(permissionPayload(actor, { ...target, canOrganize: false }, target, { ...target, canInvite: true }), {
    userId: 'member', canManage: false, canManageHousehold: true, canOrganize: false, canInvite: true,
  });
});

test('household preference saves round trip untouched settings, accept matching remote edits and detect date conflicts', () => {
  const opened = householdPreferences.parse({
    id: 'pref', privateHousehold: true, lockRecipeEditsFromOtherHouseholds: true, showAnnouncements: true, firstDayOfWeek: 0,
    recipePublic: false, recipeShowNutrition: true, recipeShowAssets: true, recipeLandscapeView: false, recipeDisableComments: false,
    newerServerSetting: 'keep me',
  });
  const keys = [...householdFlags, 'firstDayOfWeek'] as const;
  const fresh = { ...opened, showAnnouncements: false, firstDayOfWeek: 1, newerServerSetting: 'new' };
  const draft = { ...opened, firstDayOfWeek: 1, recipeShowNutrition: false };
  assert.deepEqual(mergeEdits(fresh, opened, draft, keys), { ...fresh, recipeShowNutrition: false });
  assert.throws(() => mergeEdits({ ...fresh, firstDayOfWeek: 6 }, opened, draft, keys));
  assert.equal(householdPreferences.safeParse({ ...opened, firstDayOfWeek: 7 }).success, false);
  const group = groupPreferences.parse({ id: 'pref', groupId: 'group', privateGroup: true, showAnnouncements: true });
  assert.deepEqual(mergeEdits({ ...group, showAnnouncements: false }, group, { ...group, privateGroup: false }, ['privateGroup', 'showAnnouncements']),
    { ...group, privateGroup: false, showAnnouncements: false });
});

test('planner-only last-made rules use unquoted Mealie relative dates, invalid values stay protected', () => {
  for (const operator of operatorsFor('last_made')) {
    const expression = 'last_made ' + operator + ' $NOW-30d';
    const rule = mealRule.parse({ id: 'rule', groupId: 'group', householdId: 'house', day: 'unset', entryType: 'snack',
      queryFilterString: expression, queryFilter: { parts: [{ attributeName: 'last_made', relationalOperator: operator, value: '$NOW-30d' }] } });
    const decoded = readRules(rule, true);
    assert.ok(decoded);
    assert.deepEqual(compileRules(decoded), { query: expression });
    assert.equal(readRules(rule), null);
  }
  assert.equal(compileRules([{ ...blankRule(0, 'last_made'), values: ['$NOW-0d'] }]).query, 'last_made <= $NOW-0d');
  for (const value of ['-30', '$NOW-3.5d', '$NOW-1d OR 1=1', '$NOW+1d']) {
    assert.equal(compileRules([{ ...blankRule(0, 'last_made'), values: [value] }]).error, 'invalidRelative');
  }
});
