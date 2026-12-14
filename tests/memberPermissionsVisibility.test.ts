import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ownPermissions, seesMemberPermissions } from '../src/lib/settings/householdModels';

// A plain member does not see what each member is allowed to do in the
// member list; anyone sees their own rights by opening their own profile.

test('only an administrator or a group manager sees the other members\' permissions', () => {
  assert.equal(seesMemberPermissions({ admin: false }), false);
  assert.equal(seesMemberPermissions({ admin: false, canManage: false, canInvite: true, canOrganize: true, canManageHousehold: true }), false);
  assert.equal(seesMemberPermissions({ admin: false, canManage: true }), true);
  assert.equal(seesMemberPermissions({ admin: true }), true);
});

test('own permissions list every Mealie flag, missing ones as off', () => {
  assert.deepEqual(ownPermissions({ admin: false, canInvite: true }), [
    { key: 'canManage', enabled: false }, { key: 'canOrganize', enabled: false },
    { key: 'canInvite', enabled: true }, { key: 'canManageHousehold', enabled: false },
  ]);
});

test('the member list gates the permission lines and the own profile shows them', () => {
  const list = readFileSync('src/components/settings/HouseholdMembers.tsx', 'utf8');
  const cards = list.slice(list.indexOf('members.map(member =>'));
  assert.match(cards, /seesMemberPermissions\(user\) && <MemberPermissions member=\{member\} \/>/);
  assert.doesNotMatch(cards, /chevron-right|editPermissions|onEdit=|setDraft\(/);
  assert.match(cards, /memberProfile.editAccount/);
  assert.ok(cards.indexOf('<MemberPermissions') < cards.indexOf('memberProfile.editAccount'));
  const panel = readFileSync('src/components/settings/MemberPermissions.tsx', 'utf8');
  assert.match(panel, /\[expanded, setExpanded\] = useState\(false\)/);
  assert.match(panel, /icon="shield" bareIcon/);
  assert.match(panel, /expanded && <>\s*\{ownPermissions\(member\).map/);
  const editor = readFileSync('src/components/settings/useProfilePermissions.tsx', 'utf8');
  assert.match(editor, /seesMemberPermissions\(user\)/);
  assert.match(editor, /const editable = canEditMember\(user, member\)/);
  assert.match(editor, /<MemberPermissions first member=\{member\} onEdit=\{editable \?/);
  assert.match(panel, /onPress=\{onEdit\} value=/);
  assert.match(editor, /accessibilityRole="switch" accessibilityState=\{\{ checked: draft\[key\] \}\}/);
  const profile = readFileSync('src/components/MemberProfileDialog.tsx', 'utf8');
  assert.match(profile, /\{permissions\}\s*\{!permissions && member\.id === user\?\.id && <Card>\s*<MemberPermissions first member=\{user\} title=\{t\('householdAdmin.myPermissions'\)\} \/>\s*<\/Card>\}\s*<\/FormDialog>/);
  const account = profile.slice(profile.indexOf('function MemberAccountEditor'));
  assert.match(account, /<PermissionSwitches draft=\{editableRights\.draft\} disabled=\{saving\}/);
  assert.doesNotMatch(account, /<MemberPermissions|permissionsPage/);
  assert.match(account, /if \(!edits && !accountEdited\(opened, form\)\)/);
  const copy = readFileSync('src/lib/settings/householdCopy.ts', 'utf8');
  assert.equal(copy.match(/myPermissions: '/g)?.length, 2);
});
