import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

// Lean UI rule (issue #143): text buttons carry no icon that only repeats or decorates the
// label, and screens carry no disclaimer, storage narration or implementation detail.

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return name.endsWith('.tsx') ? [path] : [];
  });
}

const DECORATIVE = ['check', 'save', 'chevron-left', 'chevron-right', 'arrow-left', 'arrow-right', 'plus'];

function decorativeTextButtons(file: string): string[] {
  const code = readFileSync(file, 'utf8');
  return [...code.matchAll(/<ActionButton\b[\s\S]*?\/>/g)].map(match => match[0]).filter(element => {
    if (/\bcompact\b/.test(element)) return false; // icon-only control: the icon is the control
    const icon = /\bicon=(?:"([^"]+)"|\{([^}]*)\})/.exec(element);
    if (!icon) return false;
    const names = icon[1] ? [icon[1]] : [...(icon[2] ?? '').matchAll(/'([^']+)'/g)].map(m => m[1]);
    // A disclosure chevron on a row (open, expand, collapse) is navigation state, not decoration.
    if (/appearance="row"/.test(element) && names.every(name => /^chevron-(right|down|up)$/.test(name))) return false;
    // The header back control keeps the platform's back chevron.
    if (/accessibilityLabel=\{t\('common\.back'\)\}/.test(element) && names.every(name => name === 'chevron-left')) return false;
    return names.some(name => DECORATIVE.includes(name));
  }).map(element => `${file}: ${element.slice(0, 120).replace(/\s+/g, ' ')}`);
}

test('text buttons do not repeat their label with a tick, arrow, chevron or plus', () => {
  const offenders = sources('src').flatMap(decorativeTextButtons);
  assert.deepEqual(offenders, []);
});

const FILLER = [/avis médical|medical advice|ärztlich|consejo médico|conselho médico/i,
  /ce téléphone|this phone|diesem Telefon|este teléfono|neste telemóvel/i, /Mifflin/i,
  /Calcul local|Calculated locally/i, /Licence Ouverte|Open Licence/i];

test('locales carry no disclaimer, storage narration or implementation detail', () => {
  const dir = 'src/i18n/locales';
  for (const name of readdirSync(dir).filter(file => file.endsWith('.json'))) {
    const text = readFileSync(join(dir, name), 'utf8');
    for (const pattern of FILLER) assert.ok(!pattern.test(text), `${name} still matches ${pattern}`);
  }
});

// Share the check across recipe and shopping checklists.
test('only the shared completion mark draws a check glyph', () => {
  const glyphs = sources('src').filter(file => !file.endsWith('AppIcon.tsx'))
    .filter(file => /name="check"|icon="check"|\b(name|icon)=\{[^}]*'check'[^}]*\}/.test(readFileSync(file, 'utf8')));
  assert.deepEqual(glyphs, [join('src', 'components', 'controls', 'Checkmark.tsx')]);
  const ingredients = readFileSync('src/components/RecipeIngredients.tsx', 'utf8');
  assert.match(ingredients, /<Tick selected=\{checked\} completion \/>/);
  const shopping = readFileSync('src/screens/ShoppingListDetailScreen.tsx', 'utf8');
  assert.doesNotMatch(shopping, /<Tick |<Checkmark /);
  assert.match(shopping, /accessibilityState=\{\{ checked: rowChecked, disabled \}\}/);
  assert.match(shopping, /item\.checked && styles\.completed/);
  assert.match(shopping, /itemTextChecked: \{ textDecorationLine: 'line-through'/);
  assert.match(ingredients, /completed: \{ opacity: [\d.]+ \}/);
  assert.match(ingredients, /textDecorationLine: 'line-through'/);
});
