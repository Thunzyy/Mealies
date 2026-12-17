import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PROJECT_AUTHOR, PROJECT_AUTHOR_URL, PROJECT_REPOSITORY_URL } from '../src/lib/legal';

test('Settings credit the author with a heart and link to the GitHub project to star it', () => {
  assert.equal(PROJECT_REPOSITORY_URL, 'https://github.com/Thunzyy/Mealies');
  assert.equal(PROJECT_AUTHOR, 'Thunzyy');
  // The name itself opens the author's GitHub profile.
  assert.equal(PROJECT_AUTHOR_URL, 'https://github.com/Thunzyy');
  const credits = readFileSync('src/components/ProjectCredits.tsx', 'utf8');
  assert.match(credits, /Linking\.openURL\(PROJECT_REPOSITORY_URL\)\.catch\(/);
  assert.match(credits, /<AppIcon name="heart" size=\{16\} color=\{colors\.accentIcon\} filled \/>/);
  assert.match(credits, /Linking\.openURL\(PROJECT_AUTHOR_URL\)\.catch\(/);
  assert.match(credits, /accessibilityRole="link" accessibilityLabel=\{PROJECT_AUTHOR\}/);
  const settings = readFileSync('src/screens/SettingsScreen.tsx', 'utf8');
  // Privacy policy comes before the version, with a separator between them.
  assert.match(settings, /<PrivacyPolicyLink first \/>\s*<SettingsRow icon="clipboard" label=\{t\('settings\.version'\)\}[^\n]*\/>\s*<SettingsRow external label=\{t\('settings\.rateApp'\)\}[^]*?openReviewPage\(\)[^]*?\/>\s*<StarProjectLink \/>\s*<\/Card>\s*<MadeWithLove \/>/);
  for (const lang of ['fr', 'en', 'de', 'es', 'pt']) {
    const section = JSON.parse(readFileSync(`src/i18n/locales/${lang}.json`, 'utf8')).settings;
    assert.ok(section.rateApp?.includes('Mealie’s'), lang);
    assert.ok(section.starOnGithub?.includes('GitHub'), lang);
    assert.ok(section.madeWith, lang);
    assert.ok(section.madeBy?.includes('{{author}}') && section.madeWithLove?.includes('{{author}}'), lang);
  }
});
