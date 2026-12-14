import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fr } from '../web/locales/fr';
import { en } from '../web/locales/en';
import { createTranslator, initialLang } from '../web/i18n';

const webDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');
const localesDir = join(webDir, 'locales');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return path === localesDir ? [] : sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}
const sources = sourceFiles(webDir).map(path => ({ path, text: readFileSync(path, 'utf8') }));
const keys = new Set(Object.keys(fr));
const isUsableKey = (key: string) => keys.has(key) || (keys.has(`${key}_one`) && keys.has(`${key}_other`));

test('French and English dictionaries have the same keys', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(fr).sort());
});

test('no dictionary value is empty', () => {
  for (const [lang, dictionary] of Object.entries({ fr, en })) {
    for (const [key, value] of Object.entries(dictionary)) assert.ok(value.trim(), `${lang}.${key} is empty`);
  }
});

test('plural keys come in one/other pairs', () => {
  for (const key of keys) {
    const plural = /^(.*)_(one|other)$/.exec(key);
    if (plural) assert.ok(keys.has(`${plural[1]}_one`) && keys.has(`${plural[1]}_other`), `${key} lacks its pair`);
  }
});

test('every t() key used in the admin app exists', () => {
  const missing: string[] = [];
  for (const { path, text } of sources) {
    for (const match of text.matchAll(/\bt\(\s*['"]([^'"]+)['"]/g)) if (!isUsableKey(match[1])) missing.push(`${path}: ${match[1]}`);
  }
  assert.deepEqual(missing, []);
});

test('every dictionary key is used somewhere in the admin app', () => {
  const all = sources.map(source => source.text).join('\n');
  const orphans = [...keys].filter(key => {
    const base = key.replace(/_(one|other)$/, '');
    return !all.includes(`'${key}'`) && !all.includes(`'${base}'`);
  });
  assert.deepEqual(orphans, []);
});

test('translator interpolates variables and picks plural forms per language', () => {
  const tFr = createTranslator('fr');
  const tEn = createTranslator('en');
  assert.equal(tFr('catalogue.count', { count: 0 }), '0 fiche');
  assert.equal(tFr('catalogue.count', { count: 2 }), '2 fiches');
  assert.equal(tEn('catalogue.count', { count: 1 }), '1 entry');
  assert.equal(tEn('catalogue.count', { count: 0 }), '0 entries');
  assert.equal(tEn('editor.revision', { revision: 7 }), 'Revision 7');
});

test('initial language: saved choice first, then the browser language', () => {
  assert.equal(initialLang('en', 'fr-FR'), 'en');
  assert.equal(initialLang('fr', 'en-US'), 'fr');
  assert.equal(initialLang(null, 'fr-CA'), 'fr');
  assert.equal(initialLang('de', 'de-DE'), 'en');
  assert.equal(initialLang(null, undefined), 'en');
});
