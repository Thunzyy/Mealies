import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createInstance } from 'i18next';
import ts from 'typescript';
import { householdCopy } from '../src/lib/settings/householdCopy';

type LanguageModule = Pick<typeof import('../src/i18n'), 'initI18n' | 'getLanguagePreference' | 'setLanguage' | 'syncDeviceLanguage'>;

const source = ts.transpileModule(readFileSync('src/i18n/index.ts', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText;

function harness(saved: string | null, deviceLanguages: string[]) {
  const i18n = createInstance();
  const preferences = {
    getItem: async () => saved,
    setItem: async (_key: string, next: string) => { saved = next; },
  };
  const exports = {};
  vm.runInNewContext(source, { exports, require: (name: string) => {
    if (name === 'i18next') return i18n;
    if (name === 'react-i18next') return { initReactI18next: { type: '3rdParty', init: () => {} } };
    if (name === '@react-native-async-storage/async-storage') return preferences;
    if (name === 'expo-localization') return { getLocales: () => deviceLanguages.map(languageCode => ({ languageCode })) };
    if (name === '../lib/settings/householdCopy') return { householdCopy };
    assert.ok(/^\.\/locales\/[\w.-]+\.json$/.test(name), `Unexpected module ${name}`);
    return JSON.parse(readFileSync(`src/i18n/${name}`, 'utf8'));
  } });
  // SAFETY: the VM evaluates the real i18n entry point with device and storage substitutes.
  const language = exports as LanguageModule;
  return { i18n, language, preferences, saved: () => saved };
}

test('new installs and removed saved languages follow the first supported device language', async () => {
  for (const saved of [null, 'ru']) {
    const { language, i18n } = harness(saved, ['it', 'de', 'fr']);
    assert.equal(await language.initI18n(), 'de');
    assert.equal(language.getLanguagePreference(), 'system');
    assert.equal(i18n.t('navigation.recipes'), 'Rezepte');
  }
  const { language } = harness(null, ['it']);
  assert.equal(await language.initI18n(), 'en');
});

test('a saved override wins until system language is explicitly selected again', async () => {
  const device = ['pt'];
  const { i18n, language, saved, preferences } = harness('fr', device);
  assert.equal(await language.initI18n(), 'fr');
  await language.syncDeviceLanguage();
  assert.equal(i18n.language, 'fr');
  await language.setLanguage('system');
  assert.equal(saved(), 'system');
  assert.equal(i18n.language, 'pt');
  device[0] = 'es';
  await language.syncDeviceLanguage();
  assert.equal(i18n.language, 'es');
  preferences.setItem = async () => { throw new Error('Storage failed'); };
  await assert.rejects(language.setLanguage('de'), /Storage failed/);
  assert.equal(i18n.language, 'es');
  assert.equal(language.getLanguagePreference(), 'system');
});
