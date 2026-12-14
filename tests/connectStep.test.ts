import assert from 'node:assert/strict';
import test from 'node:test';
import { connectOptions, isCompleteServerAddress, normalizeServerUrl, startingInputs } from '../src/lib/connectStep';
import type { AppInfo } from '../src/lib/mealieApi';

const server = (overrides: Partial<AppInfo> = {}): AppInfo => ({
  version: 'v2.8.0', enableOidc: false, oidcProviderName: '', allowPasswordLogin: true, ...overrides,
});

test('every server starts on username and password with Advanced closed, reachable or not', () => {
  assert.deepEqual(connectOptions(null), { methods: ['password', 'api-token', 'browser'], defaultMethod: 'password' });
  assert.deepEqual(connectOptions(server()), { methods: ['password', 'api-token', 'browser'], defaultMethod: 'password' });
});

test('a server with SSO adds it to the menu', () => {
  assert.deepEqual(connectOptions(server({ enableOidc: true, oidcProviderName: 'Authentik' })).methods,
    ['password', 'api-token', 'browser', 'oidc']);
});

test('a server without password sign-in drops credentials and starts on its SSO', () => {
  assert.deepEqual(connectOptions(server({ allowPasswordLogin: false, enableOidc: true, oidcProviderName: 'Authentik' })), {
    methods: ['api-token', 'browser', 'oidc'], defaultMethod: 'oidc',
  });
  assert.equal(connectOptions(server({ allowPasswordLogin: false })).defaultMethod, 'api-token');
});

test('an address is complete once its host has a domain ending, is an IP or localhost, or names a port', () => {
  for (const url of ['https://mealie.example.org', 'http://192.168.42.4', 'http://localhost', 'http://nas:9925', 'https://mealie.example.com/sub'])
    assert.equal(isCompleteServerAddress(url), true, url);
});

test('an address still being typed is not complete', () => {
  for (const url of ['https://m', 'https://mealie', 'https://mealie.', 'https://mealie.example.o', 'http://192.168.42', 'https://nas:', 'mealie.example.org', ''])
    assert.equal(isCompleteServerAddress(url), false, url);
});
test('server addresses are trimmed and lose their trailing slashes', () => {
  assert.equal(normalizeServerUrl(' https://mealie.example.com/ '), 'https://mealie.example.com');
  assert.equal(normalizeServerUrl('http://192.168.42.4:9925//'), 'http://192.168.42.4:9925');
});

test('an address without http or https is refused', () => {
  assert.equal(normalizeServerUrl('mealie.example.com'), null);
  assert.equal(normalizeServerUrl(''), null);
  assert.equal(normalizeServerUrl('https://'), null);
});

const typed = { headers: [{ name: 'CF-Access-Client-Secret', value: 'a-secret' }], username: 'anna', password: 'pw-a', apiToken: 'tok-a' };

test('another server starts from its own saved headers and account, never the previous server\'s inputs', () => {
  assert.deepEqual(startingInputs('https://b.example', 'https://a.example', { headers: [], accounts: [] }, typed),
    { headers: [], username: '', password: '', apiToken: '' });
  assert.deepEqual(startingInputs('https://b.example', 'https://a.example',
    { headers: [{ name: 'X-Key', value: 'b' }], accounts: [{ username: 'bob', password: 'pw-b' }] }, typed),
    { headers: [{ name: 'X-Key', value: 'b' }], username: 'bob', password: 'pw-b', apiToken: '' });
});

test('several saved accounts leave the fields empty for the user to pick', () => {
  const accounts = [{ username: 'bob', password: 'pw-b' }, { username: 'carl', password: 'pw-c' }];
  assert.deepEqual(startingInputs('https://b.example', 'https://a.example', { headers: [], accounts }, typed),
    { headers: [], username: '', password: '', apiToken: '' });
});

test('coming back to the same server keeps what was typed for it', () => {
  assert.deepEqual(startingInputs('https://a.example', 'https://a.example', { headers: [], accounts: [] }, typed), typed);
});
