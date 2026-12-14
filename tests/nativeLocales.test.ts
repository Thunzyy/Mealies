import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Expo applies top-level locale keys to Android too, where release lint rejects
// iOS permission strings missing from the default locale (ExtraTranslation).
test('native permission translations are scoped to iOS', () => {
  const { expo } = JSON.parse(readFileSync('app.json', 'utf8'));
  for (const [lang, path] of Object.entries<string>(expo.locales)) {
    const locale = JSON.parse(readFileSync(path, 'utf8'));
    assert.deepEqual(Object.keys(locale), ['ios'], lang);
    assert.ok(locale.ios.NSCameraUsageDescription, lang);
    assert.ok(locale.ios.NSPhotoLibraryUsageDescription, lang);
  }
});
