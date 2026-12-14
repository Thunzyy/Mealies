import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { accountEdited, memberAvatarUrl, memberDisplayName, mergeMemberAccount, recentShoppingAdditions, validateMemberAccount } from '../src/lib/memberProfile';
import { buildShoppingAddedExtras } from '../src/lib/shoppingCollaboration';
import type { ShoppingListItem } from '../src/types';

const read = (path: string) => readFileSync(path, 'utf8');
const item = (id: string, display: string, createdAt: string, authorId?: string): ShoppingListItem => ({
  id, shoppingListId: 'list', checked: false, position: 0, display, createdAt, quantity: 1,
  extras: authorId ? buildShoppingAddedExtras({ id: authorId, name: authorId }) : {},
});

test('a member is named by full name, then username', () => {
  assert.equal(memberDisplayName({ id: 'u1', username: 'clara', fullName: ' Clara ' }), 'Clara');
  assert.equal(memberDisplayName({ id: 'u1', username: 'clara', fullName: '' }), 'clara');
  assert.equal(memberAvatarUrl('https://m.example/', { id: 'u 1', cacheKey: 'k' }), 'https://m.example/api/media/users/u%201/profile.webp?cacheKey=k');
});

test('shopping additions count only items this app attributed to the member, newest first', () => {
  const lists = [
    { name: 'Weekly', listItems: [item('a', 'Milk', '2026-12-01T10:00:00Z', 'u1'), item('b', 'Eggs', '2026-12-03T10:00:00Z', 'u2')] },
    { name: 'Party', listItems: [item('c', 'Chips', '2026-12-02T10:00:00Z', 'u1'), item('d', 'Bread', '2026-12-04T10:00:00Z')] },
  ];
  assert.deepEqual(recentShoppingAdditions(lists, 'u1').map(entry => [entry.label, entry.listName]), [['Chips', 'Party'], ['Milk', 'Weekly']]);
  assert.equal(recentShoppingAdditions(lists, 'u1', 1).length, 1);
  // Items added outside the app carry no author and are never attributed.
  assert.deepEqual(recentShoppingAdditions(lists, 'nobody'), []);
});

test('an account edit keeps the password optional but at least 8 characters when given', () => {
  const base = { fullName: 'Clara', username: 'clara', email: 'clara@example.com' };
  assert.equal(validateMemberAccount({ ...base, password: '' }).success, true);
  assert.equal(validateMemberAccount({ ...base, password: 'short' }).success, false);
  assert.equal(validateMemberAccount({ ...base, password: '        ' }).success, false);
  assert.equal(validateMemberAccount({ ...base, password: 'longenough' }).success, true);
  assert.equal(validateMemberAccount({ ...base, email: 'nope', password: '' }).success, false);
  assert.equal(accountEdited(base, { ...base, password: '' }), false);
  assert.equal(accountEdited(base, { ...base, password: 'longenough' }), true);
  assert.equal(accountEdited(base, { ...base, email: 'new@example.com', password: '' }), true);
});

test('an account edit sends back the whole record with only the edited fields changed', () => {
  const fresh = { id: 'u1', fullName: 'Clara', username: 'clara', email: 'clara@example.com', admin: false, canInvite: true };
  const opened = { fullName: 'Clara', username: 'clara', email: 'clara@example.com' };
  const merged = mergeMemberAccount(fresh, opened, { ...opened, email: ' new@example.com ' });
  assert.deepEqual(merged, { ...fresh, email: 'new@example.com' });
  // Someone else renamed her meanwhile: an untouched field keeps the server's value…
  assert.equal(mergeMemberAccount({ ...fresh, fullName: 'Clara B.' }, opened, { ...opened, email: 'new@example.com' }).fullName, 'Clara B.');
  // …but editing that same field here is a conflict, not a silent overwrite.
  assert.throws(() => mergeMemberAccount({ ...fresh, fullName: 'Clara B.' }, opened, { ...opened, fullName: 'Clara C.' }));
});

test('administrators change another account through Mealie\'s admin routes, never their own here', () => {
  const api = read('src/lib/mealieApi.ts');
  assert.match(api, /'\/api\/admin\/users\/password-reset-token'/);
  assert.match(api, /'\/api\/users\/reset-password'/);
  assert.match(api, /passwordConfirm: password/);
  const save = read('src/lib/settings/memberAccount.ts');
  assert.match(save, /if \(!actor\.admin \|\| memberId === actor\.id\) throw new MemberAccountError\('forbidden'\)/);
  assert.match(save, /target\.householdId !== self\.householdId/);
  const members = read('src/components/settings/HouseholdMembers.tsx');
  assert.match(members, /user\.admin && member\.id !== user\.id && <ActionButton style=\{styles\.memberEdit\} label=\{t\('memberProfile\.editAccount'\)\}/);
  for (const lang of ['fr', 'en', 'de', 'es', 'pt']) {
    const locale = JSON.parse(read(`src/i18n/locales/${lang}.json`)).memberProfile;
    for (const key of ['editAccount', 'newPassword', 'recipesAdded', 'timesCooked', 'lastCooked', 'shopping', 'openProfile']) assert.ok(locale[key], `${lang}.${key}`);
    for (const code of ['invalid', 'forbidden', 'scope', 'conflict', 'duplicate', 'external', 'password', 'unavailable']) assert.ok(locale.errors[code], `${lang}.errors.${code}`);
  }
});

test('cooking history shows who did it, with their photo, and opens their profile', () => {
  const footer = read('src/components/RecipeFooter.tsx');
  assert.match(footer, /<MemberAvatar member=\{author\} size=\{40\} \/>/);
  assert.match(footer, /onPress=\{\(\) => setProfile\(author\)\}/);
  assert.match(footer, /t\('recipeFooter\.addedByOn'/);
  assert.match(footer, /<MemberProfileDialog member=\{profile\}/);
});

test('compact recipe cards pin meal type and time to the bottom, as the other views do', () => {
  const card = read('src/components/RecipeCard.tsx');
  assert.match(card, /compactContent: \{ flexDirection: 'row', alignItems: 'stretch'/);
  assert.match(card, /isCompact \? styles\.compactInfo : styles\.info/);
  assert.match(card, /gridMeta: \{[^}]*marginTop: 'auto'/);
});

test('a lone OK in an alert is centered; day nutrition totals have no tile background', () => {
  const alert = read('src/components/AppAlertProvider.tsx');
  assert.match(alert, /const single = !menu && buttons\.length === 1;/);
  assert.match(alert, /appearance=\{inline \|\| single \? 'pill' : 'row'\}/);
  const nutrition = read('src/components/PlanningNutrition.tsx');
  const tile = nutrition.slice(nutrition.indexOf('  tile:'), nutrition.indexOf('  tileText:'));
  assert.doesNotMatch(tile, /backgroundColor/);
});

test('language is the last preference row', () => {
  const settings = read('src/screens/SettingsScreen.tsx');
  const preferences = settings.slice(settings.indexOf("t('settings.preferences')"), settings.indexOf("t('settings.app')"));
  assert.match(preferences, /appNotifications\.title[\s\S]*icon="globe" value=\{currentLanguageLabel\}[^>]*[\s\S]*?\/>\s*<\/Card>/);
  assert.doesNotMatch(preferences, /settings\.server|settings\.imageGeneration|mealPlan\.mealHours/);
  const cooking = settings.slice(settings.indexOf("t('settings.cooking')"), settings.indexOf("t('settings.preferences')"));
  assert.match(cooking, /settings\.ingredientUnits[\s\S]*mealPlan\.mealHours/);
});

test('the profile shows recipe photos, ingredient photos and the member\'s photo beside their events', () => {
  const lists = [{ name: 'Weekly', listItems: [{ ...item('a', '1 Carotte', '2026-12-01T10:00:00Z', 'u1'), note: 'carotte' }] }];
  assert.deepEqual(recentShoppingAdditions(lists, 'u1')[0].source, { food: undefined, note: 'carotte' });
  const profile = read('src/components/MemberProfileDialog.tsx');
  assert.match(profile, /<PlanningRecipeThumbnail recipe=\{recipe\} compact=\{!large\}/);
  assert.match(profile, /<ShoppingItemPhoto item=\{item\.source\} \/>/);
  assert.match(profile, /<MemberAvatar member=\{member\} size=\{22\} \/>/);
  assert.doesNotMatch(profile, /shoppingHint|passwordHint/);
  // A set password is shown masked; leaving it untouched keeps it.
  assert.match(profile, /placeholder="••••••••"/);
});

test('recipe nutrition keeps bare icons: no tinted disc or fill behind the values', () => {
  const nutrition = read('src/components/RecipeDeclaredNutrition.tsx');
  assert.doesNotMatch(nutrition, /backgroundColor|primaryLight/, 'No tinted disc or fill behind the values');
});

test('member details close over the mounted list without dismissing Manage members', () => {
  const members = read('src/components/settings/HouseholdMembers.tsx');
  assert.match(members, /memberPage = <MemberProfileDialog[\s\S]*?onClose=\{\(\) => setProfile\(undefined\)\}/);
  assert.match(members, /title=\{title\} busy=\{busy \|\| !!profile\}[\s\S]*?<\/FormDialog>\s*\{memberPage\}/);
  assert.doesNotMatch(members, /return <MemberProfileDialog|setProfile\(undefined\); onClose\(/);
});
