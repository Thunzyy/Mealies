import test from 'node:test';
import assert from 'node:assert/strict';
import { MealieDirectory, publicHost, resolveMode, sha256, type MealieFetch } from '../src/instance.ts';
import { PushStore } from '../src/store.ts';
import { openSqlite } from '../src/sqlite-db.ts';
import { uuid } from './helpers.ts';

const now = Date.UTC(2026, 11, 9, 12);

test('publicHost refuses private, local and single-label hosts without DNS', () => {
  for (const url of ['http://192.168.42.2:9925', 'http://10.0.0.4', 'http://100.101.102.103', 'http://127.0.0.1',
    'http://169.254.1.1', 'http://[::1]', 'http://[fd00::1]', 'http://[fe80::1]', 'http://mealie', 'http://mealie.local',
    'http://nas.home.arpa', 'http://mealie.internal', 'http://localhost:9000']) assert.equal(publicHost(url), false, url);
  for (const url of ['https://mealie.example.com', 'http://203.0.114.9', 'https://[2a01:4f8::1]', 'https://box.tail1234.ts.net'])
    assert.equal(publicHost(url), true, url);
});

test('HTTP always uses a household channel without outbound requests, even for split DNS and old caches', async () => {
  const store = new PushStore(await openSqlite(':memory:'));
  const url = 'http://insecure.example.com';
  let probes = 0;
  const fetcher: MealieFetch = async () => { probes++; return { status: 200, body: { version: 'v3.17.0' } }; };
  assert.equal(await resolveMode(url, fetcher, store, now), 'open');
  await store.saveInstanceMode(await sha256(url), 'verified', now, 60_000);
  assert.equal(await resolveMode(url, fetcher, store, now + 1), 'open');
  assert.equal(probes, 0);
});

test('resolveMode probes the about endpoint and caches the answer for an hour', async () => {
  const store = new PushStore(await openSqlite(':memory:'));
  const calls: string[] = [];
  const answers = new Map<string, Awaited<ReturnType<MealieFetch>> | Error>(Object.entries({
    'https://ok.example.com/api/app/about': { status: 200, body: { version: 'v3.17.0' } },
    'https://access.example.com/api/app/about': { status: 302, body: null, location: 'https://team.cloudflareaccess.com/login' },
    'https://403.example.com/api/app/about': { status: 403, body: null },
    'https://busy.example.com/api/app/about': { status: 503, body: null },
    'https://other.example.com/api/app/about': { status: 200, body: { hello: 'world' } },
    'https://down.example.com/api/app/about': new Error('timeout'),
  }));
  const fetcher: MealieFetch = async url => {
    calls.push(url);
    const answer = answers.get(url);
    if (answer instanceof Error || !answer) throw answer ?? new Error('unexpected');
    return answer;
  };
  assert.equal(await resolveMode('https://ok.example.com', fetcher, store, now), 'verified');
  assert.equal(await resolveMode('http://plain.example.com', fetcher, store, now), 'open');
  assert.equal(await resolveMode('https://access.example.com', fetcher, store, now), 'open', 'an auth proxy hides the instance');
  assert.equal(await resolveMode('https://403.example.com', fetcher, store, now), 'open');
  assert.equal(await resolveMode('https://other.example.com', fetcher, store, now), 'open');
  assert.equal(await resolveMode('https://down.example.com', fetcher, store, now), 'open');
  assert.equal(await resolveMode('https://busy.example.com', fetcher, store, now), 'unavailable',
    'a public Mealie in an outage never sends its members to a household channel');
  assert.equal(await resolveMode('http://192.168.42.2:9925', fetcher, store, now), 'open');
  assert.equal(calls.length, 6, 'neither HTTP nor a private address is probed');
  assert.ok(calls.every(url => url.startsWith('https://')));
  assert.equal(await resolveMode('https://ok.example.com', fetcher, store, now + 59 * 60_000), 'verified');
  assert.equal(calls.length, 6, 'cached');
  await resolveMode('https://busy.example.com', fetcher, store, now + 6 * 60_000);
  await resolveMode('https://down.example.com', fetcher, store, now + 6 * 60_000);
  assert.equal(calls.length, 8, 'failures are probed again after five minutes');
  await resolveMode('https://ok.example.com', fetcher, store, now + 61 * 60_000);
  assert.equal(calls.length, 9, 'probed again after an hour');
});

test('MealieDirectory reads the member and checks the household directory', async () => {
  const self = { id: uuid(1), groupId: uuid(10), householdId: uuid(20), admin: false, canManageHousehold: true };
  const other = { id: uuid(2), groupId: uuid(10), householdId: uuid(20) };
  let members = { items: [self, other], total: 2 };
  const seen: (string | undefined)[] = [];
  const directory = new MealieDirectory('https://ok.example.com', async (url, token) => {
    seen.push(token);
    if (token !== 'good') return { status: 401, body: null };
    return { status: 200, body: url.endsWith('/api/users/self') ? self : members };
  });
  assert.deepEqual(await directory.self('good'), self);
  await assert.rejects(directory.self('bad'), { name: 'Error', status: 401 });
  assert.deepEqual([...(await directory.members(self, 'good')).keys()], [uuid(1), uuid(2)]);
  members = { items: [self, { ...other, householdId: uuid(21) }], total: 2 };
  await assert.rejects(directory.members(self, 'good'), 'a member of another household is refused');
  members = { items: [self], total: 2 };
  await assert.rejects(directory.members(self, 'good'), 'a partial page is refused');
  assert.deepEqual(seen.slice(0, 2), ['good', 'bad']);
});
