import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('profile management entries, counters and privacy stay within native navigation', () => {
  const screen = readFileSync('src/components/MealieProfileSection.tsx', 'utf8');
  const settings = readFileSync('src/screens/SettingsScreen.tsx', 'utf8');
  for (const name of ['HouseholdSettings', 'DataSettings', 'DeliverySettings']) assert.ok(screen.includes('<' + name));
  // The group section (group settings, data, migrations) was removed from Settings on 2026-11-06.
  assert.equal(screen.includes('MigrationSettings'), false);
  assert.doesNotMatch(screen + settings, /WebView|ProfileWebForm|openWeb|openURL|openBrowserAsync/);
});

test('settings link only to the public privacy policy, outside Mealie management screens', () => {
  const settings = readFileSync('src/screens/SettingsScreen.tsx', 'utf8');
  const link = readFileSync('src/components/PrivacyPolicyLink.tsx', 'utf8');
  const legal = readFileSync('src/lib/legal.ts', 'utf8');
  assert.match(settings, /<PrivacyPolicyLink /);
  assert.match(link, /Linking\.openURL\(PRIVACY_POLICY_URL\)/);
  assert.match(legal, /PRIVACY_POLICY_URL = 'https:\/\//);
  for (const locale of ['en', 'fr', 'de', 'es', 'pt']) {
    const messages = JSON.parse(readFileSync(`src/i18n/locales/${locale}.json`, 'utf8'));
    assert.ok(messages.settings.privacyPolicy, locale);
  }
});
