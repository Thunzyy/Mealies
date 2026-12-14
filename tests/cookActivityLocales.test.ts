import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const KEYS = [
  'step', 'timerDone', 'paused', 'alarmTitle', 'alarmBody', 'alarmBodyLabel', 'activityChannel', 'alarmChannel',
  'deniedTitle', 'deniedBody', 'exactTitle', 'exactBody', 'openSettings', 'later',
];
const dir = 'src/i18n/locales';

test('every locale translates the cooking activity texts', () => {
  const files = readdirSync(dir).filter(file => /^[a-z]{2}\.json$/.test(file));
  assert.equal(files.length, 11);
  for (const file of files) {
    const section = JSON.parse(readFileSync(`${dir}/${file}`, 'utf8')).cookActivity ?? {};
    for (const key of KEYS) assert.ok(String(section[key] ?? '').trim(), `${file}: cookActivity.${key}`);
    assert.match(section.step, /\{\{current\}\}/, file);
    assert.match(section.step, /\{\{total\}\}/, file);
    assert.match(section.alarmBody, /\{\{recipe\}\}/, file);
    assert.match(section.alarmBodyLabel, /\{\{recipe\}\}/, file);
    assert.match(section.alarmBodyLabel, /\{\{label\}\}/, file);
  }
});
