import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const KEYS = [
  'today', 'tomorrow', 'nextHeading', 'caloriesHeading', 'nothingPlanned', 'refresh', 'signedOut', 'noGoal',
  'kcal', 'left', 'atMostLeft', 'over', 'planned', 'missing', 'more', 'tomorrowAt',
];
const PLACEHOLDERS = {
  kcal: ['amount'], left: ['amount'], atMostLeft: ['amount'], over: ['amount'],
  planned: ['planned', 'goal'], missing: ['count'], more: ['count'], tomorrowAt: ['time'],
} satisfies Record<string, string[]>;
const dir = 'src/i18n/locales';

test('every locale translates the home-screen widget texts', () => {
  const files = readdirSync(dir).filter(file => /^[a-z]{2}\.json$/.test(file));
  assert.equal(files.length, 11);
  for (const file of files) {
    const section = JSON.parse(readFileSync(`${dir}/${file}`, 'utf8')).homeWidgets ?? {};
    for (const key of KEYS) assert.ok(String(section[key] ?? '').trim(), `${file}: homeWidgets.${key}`);
    for (const [key, names] of Object.entries(PLACEHOLDERS)) {
      for (const name of names) assert.ok(String(section[key]).includes(`{{${name}}}`), `${file}: homeWidgets.${key}`);
    }
  }
});
