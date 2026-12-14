import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { editedProfileFields, managementLinks, passwordStrength, profileUpdate, readStartupTab, startupKey } from '../src/lib/profileSettings';

const viewer = { id: 'reader', username: 'reader', groupSlug: 'group', group: 'Group', household: 'Home', admin: false };
test('profile edits preserve untouched concurrent changes and reject conflicting edits to the same field', () => {
  const opened = { ...viewer, authMethod: 'Mealie', fullName: 'Reader', email: 'reader@example.test', advanced: false,
    canInvite: false, canManage: false, canManageHousehold: false, canOrganize: false, showAnnouncements: true };
  const changes = editedProfileFields(opened, { ...opened, fullName: 'New name' });
  assert.deepEqual(changes, { fullName: 'New name' });
  const fresh = { ...opened, advanced: true, username: 'new-user', canOrganize: true };
  const payload = profileUpdate(fresh, changes, opened);
  assert.equal(payload.advanced, true);
  assert.equal(payload.canOrganize, true);
  assert.equal(payload.username, 'new-user');
  assert.equal(payload.fullName, 'New name');
  assert.throws(() => profileUpdate({ ...fresh, fullName: 'Conflicting' }, changes, opened));
  assert.equal(profileUpdate({ ...fresh, fullName: 'New name' }, changes, opened).fullName, 'New name');
});
test('one household directory for every role, with separate invitation and integration permissions', () => {
  for (const admin of [false, true]) for (const canManage of [false, true]) {
    const links = managementLinks({ ...viewer, admin, canManage });
    assert.deepEqual(links.household, ['members', 'privacy', 'announcements']);
    assert.deepEqual(links.library, ['totalRecipes', 'totalCategories', 'totalTags', 'totalFoods', 'totalTools']);
    assert.deepEqual(links.integrations, ['server', 'imageGeneration']);
  }
  const manager = { ...viewer, canInvite: true, canManageHousehold: true, canManage: true, advanced: true };
  assert.deepEqual(managementLinks(manager, false).household, ['members', 'householdSettings', 'privacy', 'announcements']);
  assert.ok(!managementLinks(viewer, true).household.includes('invite'));
  const all = managementLinks(manager, true);
  assert.deepEqual(all.household, ['members', 'invite', 'householdSettings', 'privacy', 'announcements']);
  assert.deepEqual(all.integrations, ['server', 'imageGeneration', 'tokens', 'webhooks']);
  const destinations = Object.values(all).flat();
  assert.equal(new Set(destinations).size, destinations.length);
});

test('startup tabs are scoped to this account and unknown saved values open Recipes', () => {
  assert.equal(readStartupTab('Shopping'), 'Shopping');
  assert.equal(readStartupTab('MealPlan'), 'MealPlan');
  assert.equal(readStartupTab('Settings'), 'Recipes');
  assert.equal(readStartupTab(null), 'Recipes');
  assert.equal(startupKey('https://example.org/', 'first'), startupKey('https://example.org', 'first'));
  assert.notEqual(startupKey('https://example.org', 'first'), startupKey('https://example.org', 'second'));
});

test('password strength follows Mealie common-word and repetition rules', () => {
  assert.equal(passwordStrength('Mealie!12345678'), 'weak');
  assert.equal(passwordStrength('aaaaaaaa'), 'weak');
  assert.equal(passwordStrength('AZp9!kL$3mY7q?TV'), 'veryStrong');
});

test('profile shares settings surfaces and keeps save and password actions guarded', () => {
  const profile = readFileSync('src/components/ProfileDialog.tsx', 'utf8');
  assert.match(profile, /<SettingsAvatar large/);
  assert.match(profile, /disabled=\{!dirty \|\| !username.trim\(\) \|\| !fullName.trim\(\) \|\| !emailValid\}/);
  assert.match(profile, /onPassword && <Card>\s*<SettingsRow first icon="shield" bareIcon label=\{t\('profile.password'\)\} disabled=\{busy\} onPress=\{onPassword\}/);
  assert.doesNotMatch(profile, /signInMethods|profile\.privacy|showAnnouncements|profile\.announcements/);
  const settings = readFileSync('src/components/MealieProfileSection.tsx', 'utf8');
  assert.match(settings, /settings\.household[\s\S]*links\.household\.map\(row\)/);
  assert.match(settings, /privacy: .*profile\.privacy.*setManagement\('privacy'\)/);
  assert.match(settings, /members: .*profile\.members.*stats\?\.totalUsers.*setManagement\('members'\)/);
  assert.doesNotMatch(settings, /profile\.totalUsers/);
  const notifications = readFileSync('src/components/settings/NotificationSettings.tsx', 'utf8');
  assert.match(notifications, /api\.updateSelf\(user.id, \{ showAnnouncements: !user.showAnnouncements \}, scope, user\)/);
  assert.match(readFileSync('src/components/FormDialog.tsx', 'utf8'), /SettingsAppearance.Provider value=\{page\}/);
  for (const language of ['fr', 'en', 'de', 'es', 'pt']) {
    const labels = JSON.parse(readFileSync(`src/i18n/locales/${language}.json`, 'utf8')).profile;
    assert.ok(labels.nameHelp);
  }
});

test('password sits above the same profile editor and only dismisses its own page', () => {
  const section = readFileSync('src/components/MealieProfileSection.tsx', 'utf8');
  assert.match(section, /const basePanel = panel === 'password' \? 'edit' : panel/);
  assert.match(section, /<ProfileDialog key=\{basePanel\} panel=\{basePanel\}/);
  assert.match(section, /covered=\{panel === 'password'\}/);
  assert.match(section, /<ProfileDialog panel="password"[\s\S]*current === 'password' \? 'edit' : current/);
  assert.match(section, /current === basePanel \? undefined : current/);
});

test('settings portals do not participate in the vertical gap between sections', () => {
  const page = readFileSync('src/components/FormDialog.tsx', 'utf8');
  assert.match(page, /<Dialog style=\{styles\.portalAnchor\}/);
  assert.match(page, /portalAnchor: \{ position: 'absolute' \}/);
});

test('shared privacy and announcements each have a single destination, separate from personal notifications', () => {
  const source = readFileSync('src/components/settings/HouseholdPreferences.tsx', 'utf8');
  const [home, shared] = source.split('export function SharedPreferences');
  assert.doesNotMatch(home, /privateHousehold|lockRecipeEditsFromOtherHouseholds|showAnnouncements/);
  assert.equal(shared.match(/householdAdmin\.privacyHelp/g)?.length, 1);
  assert.match(shared, /if \(user\.canManageHousehold\) home\.submit\(\)/);
  assert.match(shared, /if \(user\.canManage\) group\.submit\(\)/);
  for (const language of ['fr','en','de','es','pt']) {
    const { profile } = JSON.parse(readFileSync('src/i18n/locales/' + language + '.json', 'utf8'));
    assert.ok(profile.privacy && profile.sharedAnnouncements && profile.householdAnnouncements && profile.groupAnnouncements);
    assert.notEqual(profile.householdAnnouncements, profile.groupAnnouncements);
  }
});

test('image keys and API tokens share the credential row and destructive sheet, with token creation kept separate', () => {
  const tokens = readFileSync('src/components/settings/ApiTokensPage.tsx', 'utf8');
  const keys = readFileSync('src/components/settings/ImageGenerationSettings.tsx', 'utf8');
  const credential = readFileSync('src/components/settings/ApiCredential.tsx', 'utf8');
  for (const page of [tokens, keys]) {
    assert.match(page, /<FormDialog nativePickers belowSheet visible page/);
    assert.match(page, /<ApiCredentialRow /);
    assert.match(page, /<ApiCredentialSheet /);
  }
  assert.match(credential, /<AppSheet visible[\s\S]*icon: 'trash'[\s\S]*destructive: true/);
  const [creation, existing] = tokens.split('function TokenDetails');
  assert.match(creation, /api\.createProfileToken\(name\.trim\(\), scope\)/);
  assert.match(creation, /Clipboard\.setString\(secret\)/);
  assert.doesNotMatch(existing, /Clipboard|result\.token|setSecret/);
  assert.match(existing, /AppAlert\.alert[\s\S]*style: 'destructive'[\s\S]*api\.revokeProfileToken\(token\.id, scope\)/);
  for (const lang of ['en', 'fr', 'de', 'es', 'pt']) {
    const { profile } = JSON.parse(readFileSync('src/i18n/locales/' + lang + '.json', 'utf8'));
    for (const key of ['newToken', 'generate', 'tokenActive', 'tokenCreated', 'oneTime', 'revokeQuestion']) assert.ok(profile[key], lang + '.' + key);
  }
});
