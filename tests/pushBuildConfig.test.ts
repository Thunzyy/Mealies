import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

function expoExtra(relay?: string) {
  const env = { ...process.env };
  delete env.MEALIE_PUSH_RELAY_URL;
  if (relay !== undefined) env.MEALIE_PUSH_RELAY_URL = relay;
  const result = spawnSync(process.execPath, ['-e', `
    const configure = require('./app.config.js');
    console.log(JSON.stringify(configure({ config: { extra: {} } }).extra));
  `], { env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('Expo builds use the shared notification relay without local configuration', () => {
  assert.equal(expoExtra().pushRelayUrl, 'https://push-mealie.pgnrd.fr');
  assert.equal(expoExtra('  ').pushRelayUrl, 'https://push-mealie.pgnrd.fr');
});

test('forks can configure a different notification relay at build time', () => {
  assert.equal(expoExtra('https://push.example.org/').pushRelayUrl, 'https://push.example.org');
});

test('Android prebuild requires a matching Firebase client, never a service account', t => {
  const dir = mkdtempSync(join(tmpdir(), 'mealie-fcm-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'client.json');
  const validate = (path: string) => spawnSync(process.execPath, ['-e', `
    const config = require('./app.config.js')({config: {android: {package: 'test.app'}}});
    const mod = require('./plugins/withAndroidFirebase.js')(config);
    mod.mods.android.dangerous({...mod, modRequest: {projectRoot: process.cwd()}});
  `], { env: { ...process.env, GOOGLE_SERVICES_JSON: path, HOME: dir, USERPROFILE: dir }, encoding: 'utf8' });
  assert.match(validate('').stderr, /Android push requires/);
  const client = { project_info: { project_number: '123' }, client: [{
    client_info: { android_client_info: { package_name: 'test.app' }, mobilesdk_app_id: '1:123:android:abc' },
    api_key: [{ current_key: 'fixture' }],
  }] };
  writeFileSync(file, JSON.stringify(client));
  assert.equal(validate(file).status, 0);
  writeFileSync(file, JSON.stringify({ ...client, private_key: 'fixture' }));
  assert.match(validate(file).stderr, /Expected the Firebase Android client/);
  writeFileSync(file, JSON.stringify(client).replace('test.app', 'different.app'));
  assert.match(validate(file).stderr, /Expected the Firebase Android client/);
});
