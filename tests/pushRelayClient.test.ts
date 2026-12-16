import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import { z } from 'zod';
import * as contract from '../src/lib/push/contract';

type RelayModule = typeof import('../src/lib/push/relay');
type ClientModule = typeof import('../src/lib/push/client');

const transpile = (file: string) => ts.transpileModule(readFileSync(file, 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText;
const relaySource = transpile('src/lib/push/relay.ts');
const clientSource = transpile('src/lib/push/client.ts');

class MealieHttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const group = '00000000-0000-4000-8000-000000000010';
const household = '00000000-0000-4000-8000-000000000020';
const user = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';

function harness(mode: 'verified' | 'open' | undefined, buildRelay = 'https://push.example.org', previews = false, photos = false, portraits = false) {
  const storage = new Map<string, string>();
  const secure = new Map<string, string>();
  const bodies: RequestInit['body'][] = [];
  const calls: { url: string; method: string; headers: Record<string, string> }[] = [];
  const down = new Set<string>();
  const home = { id: household, groupId: group, users: [{ id: other }, { id: user }],
    preferences: { id: '00000000-0000-4000-8000-000000000030' } };
  const reads: string[] = [];
  const asyncStorage = {
    getItem: async (key: string) => storage.get(key) ?? null,
    setItem: async (key: string, value: string) => { storage.set(key, value); },
    removeItem: async (key: string) => { storage.delete(key); },
  };
  const relayExports = {};
  vm.runInNewContext(relaySource, { exports: relayExports, require: (name: string) => {
    if (name === 'react') return { useSyncExternalStore: () => undefined };
    if (name === 'expo-constants') return { expoConfig: { extra: { pushRelayUrl: buildRelay } } };
    if (name === '@react-native-async-storage/async-storage') return asyncStorage;
    if (name === 'zod') return { z };
    if (name === './contract') return contract;
    throw new Error('Unexpected module ' + name);
  } });
  // SAFETY: the VM evaluated the real relay module with storage and build-config substitutes.
  const relay = relayExports as RelayModule;
  const clientExports = {};
  vm.runInNewContext(clientSource, { exports: clientExports, Headers, AbortController, setTimeout, clearTimeout, JSON,
    require: (name: string) => {
      if (name === './relay') return relay;
      if (name === './contract') return contract;
      if (name === 'zod') return { z };
      if (name === 'expo-crypto') return { randomUUID: () => crypto.randomUUID(), CryptoDigestAlgorithm: { SHA256: 'sha256' },
        digestStringAsync: async (algorithm: string, value: string) => createHash(algorithm).update(value).digest('hex') };
      if (name === 'expo-secure-store') return {
        getItemAsync: async (key: string) => secure.get(key) ?? null,
        setItemAsync: async (key: string, value: string) => { secure.set(key, value); },
      };
      if (name === '@react-native-async-storage/async-storage') return asyncStorage;
      if (name === '../mealieApi') return { MealieHttpError, request: async (schema: z.ZodType, path: string) => {
        assert.equal(path, '/api/households/self');
        reads.push(path);
        return schema.parse(home);
      }, requestVoid: async () => {} };
      if (name === 'expo/fetch') return { fetch: async (url: string, init: RequestInit) => {
        assert.ok(url.startsWith('https://'));
        assert.equal(init.redirect, 'error');
        assert.equal(init.credentials, 'omit');
        const headers = Object.fromEntries(new Headers(init.headers));
        bodies.push(init.body);
        calls.push({ url, method: init.method ?? 'GET', headers });
        if ([...down].some(relay => url.startsWith(relay + '/'))) throw new TypeError('Network request failed');
        if (url.endsWith('/availability')) return Response.json(mode ? { version: 1, available: true, mode, previews, photos, portraits } : { version: 1, available: true });
        if (init.method === 'DELETE') return new Response(null, { status: 204 });
        if (url.endsWith('/client-events')) return Response.json({ queued: true });
        return Response.json({ version: 1, available: true, householdManager: false, installation: null });
      } };
      throw new Error('Unexpected module ' + name);
    } });
  // SAFETY: the VM evaluated the real push client with transport and storage substitutes.
  const client = clientExports as ClientModule;
  const scope = { serverUrl: mode === 'open' ? 'http://192.168.42.2:9000' : 'https://mealie.example.org',
    token: 'session-token', isCurrent: () => true,
    member: { id: user, groupId: group, householdId: household } };
  return { relay, client, bodies, calls, storage, scope, down, home, reads };
}

test('a relay typed by the user is validated; empty returns to the build relay', async () => {
  const { relay } = harness('open');
  assert.equal(relay.pushRelayUrl(' https://push.example.net/ '), 'https://push.example.net');
  assert.equal(relay.pushRelayUrl('http://192.168.1.5:8090'), undefined);
  for (const bad of ['push.example.net', 'ftp://x.example', 'https://user:pw@x.example', 'https://x.example/?a=1'])
    assert.equal(relay.pushRelayUrl(bad), undefined, bad);
  await relay.loadPushRelay();
  assert.equal(relay.activePushRelay(), 'https://push.example.org');
  await assert.rejects(relay.savePushRelay('nope', async () => {}));
});

test('HTTP households send labels only over HTTPS to a preview-capable relay', async () => {
  for (const previews of [false, true]) {
    const { client, relay, bodies, calls, scope } = harness('open', undefined, previews);
    await relay.loadPushRelay();
    await client.publishClientEvent(scope, { id: crypto.randomUUID(), kind: 'shoppingItemAdded',
      target: { screen: 'shopping' }, occurredAt: Date.now(), preview: { actor: 'Jo', name: 'Milk' } });
    assert.equal(String(bodies.at(-1)).includes('Milk'), previews);
    assert.ok(calls.at(-1)?.url.startsWith('https://push.example.org/'));
    assert.equal(calls.at(-1)?.headers.authorization, undefined);
  }
});

test('the mobile client strips photos for older relays and never sends Mealie credentials with LAN images', async () => {
  for (const [photos, portraits] of [[false,false], [true,false], [true,true]]) {
    const { client, relay, bodies, calls, scope } = harness('open', undefined, true, photos, portraits);
    await relay.loadPushRelay();
    await client.publishClientEvent(scope, { id: crypto.randomUUID(), kind: 'shoppingItemAdded',
      target: { screen: 'shopping' }, occurredAt: Date.now(), preview: { actor: 'Jo', name: 'Milk' }, photo: 'YWJj', avatar: 'REVG' });
    assert.equal(String(bodies.at(-1)).includes('REVG'), portraits);
    assert.equal(String(bodies.at(-1)).includes('YWJj'), photos);
    assert.equal(String(bodies.at(-1)).includes('Milk'), true);
    assert.equal(calls.at(-1)?.headers.authorization, undefined);
  }
});

test('open phones share an opaque channel across addresses and rotate it on membership changes', async () => {
  const { relay, client, calls, scope, home, reads } = harness('open');
  await relay.loadPushRelay();
  await client.loadPushStatus(scope);
  const status = calls.find(call => call.url.endsWith('/status'));
  assert.ok(status);
  const part = z.uuid({ version: 'v8' });
  const channel = () => ['x-mealie-group', 'x-mealie-household'].map(key => part.parse(calls.at(-1)?.headers[key]));
  const original = channel();
  for (const raw of [group, household, other, home.preferences.id, scope.token]) assert.ok(!JSON.stringify(calls).includes(raw));
  assert.equal(status.headers['x-mealie-user'], user);
  await client.enrollPush(scope, crypto.randomUUID(), 'token', 'fr', true);
  await client.publishClientEvent(scope, {
    id: crypto.randomUUID(), kind: 'shoppingItemAdded', target: { screen: 'shopping' }, occurredAt: Date.now(),
  });
  assert.ok(calls.at(-1)?.url.endsWith('/client-events'));
  assert.ok(calls.every(call => call.url.startsWith('https://push.example.org/')));
  assert.equal(scope.serverUrl, 'http://192.168.42.2:9000');
  assert.deepEqual(channel(), original);
  assert.equal(reads.length, 1);
  home.users.reverse();
  await client.loadPushStatus({ ...scope, serverUrl: 'http://100.80.1.2:9000', member: { ...scope.member, id: other } });
  assert.deepEqual(channel(), original);
  home.users = [{ id: user }];
  await client.loadPushStatus(scope);
  assert.notDeepEqual(channel(), original);
  const rotated = channel();
  await relay.savePushRelay('https://push.example.net', async () => {});
  await client.loadPushStatus(scope);
  assert.notDeepEqual(channel(), rotated);
  assert.equal(calls.some(call => 'authorization' in call.headers), false);
});

test('no legacy fallback when the authenticated household, roster or private input is missing', async () => {
  const { relay, client, calls, scope, home } = harness('open');
  await relay.loadPushRelay();
  home.users = [{ id: other }];
  assert.equal((await client.loadPushStatus(scope)).available, false);
  home.users = [{ id: user }];
  home.id = other;
  assert.equal((await client.loadPushStatus(scope)).available, false);
  home.id = household;
  home.preferences.id = '';
  await assert.rejects(client.loadPushStatus(scope));
  assert.ok(calls.every(call => call.url.endsWith('/availability')));
});

test('verified mode sends the session token only to an https relay', async () => {
  const secure = harness('verified');
  await secure.relay.loadPushRelay();
  await secure.client.loadPushStatus(secure.scope);
  assert.equal(secure.calls.find(call => call.url.endsWith('/status'))?.headers.authorization, 'Bearer session-token');
  assert.equal(secure.reads.length, 0);
  secure.calls.length = 0;
  const plain = await secure.client.loadPushStatus({ ...secure.scope, serverUrl: 'http://192.168.42.2:9000' });
  assert.equal(plain.available, false);
  assert.ok(secure.calls.every(call => !call.headers.authorization));
});

test('HTTP stays between phone and Mealie, including when a relay is missing', async () => {
  for (const build of ['', 'http://relay.example.org']) {
    const { client, relay, scope, calls, reads } = harness('open', build);
    await relay.loadPushRelay();
    assert.equal((await client.loadPushStatus(scope)).available, false);
    assert.deepEqual(calls, []);
    assert.deepEqual(reads, []);
  }
});

test('a saved HTTP relay receives no secrets and is not silently replaced', async () => {
  const plain = harness('open');
  plain.storage.set('mealie_mobile.push_relay.v1', 'http://192.168.1.5:8090');
  await plain.relay.loadPushRelay();
  assert.equal(plain.relay.activePushRelay(), 'http://192.168.1.5:8090');
  const status = await plain.client.loadPushStatus(plain.scope);
  assert.equal(status.available, false);
  assert.equal(plain.calls.length, 0);
});

test('an older relay without modes is treated as verifying', async () => {
  const { relay, client, calls, scope } = harness(undefined);
  await relay.loadPushRelay();
  await client.loadPushStatus(scope);
  assert.equal(calls.find(call => call.url.endsWith('/status'))?.headers.authorization, 'Bearer session-token');
});

test('switching relay revokes the installation on the previous relay first', async () => {
  const { relay, client, calls, storage, scope } = harness('open');
  await relay.loadPushRelay();
  await client.savePushKey(scope, 'account');
  await relay.savePushRelay('https://push.example.net', () => client.revokeOtherPushKeys(scope));
  const revoked = calls.find(call => call.method === 'DELETE');
  assert.ok(revoked?.url.startsWith('https://push.example.org/'), 'revoked on the previous relay');
  assert.equal(relay.activePushRelay(), 'https://push.example.net');
  assert.equal(storage.get('mealie_mobile.push_relay.v1'), 'https://push.example.net');
  assert.notEqual(client.pushAccountKey(scope.serverUrl, { id: user }), client.pushAccountKey(scope.serverUrl, { id: user },
    'https://push.example.org'), 'a new relay is a new push session');
  assert.equal(client.pushChoiceKey(scope.serverUrl, { id: user }), client.pushAccountKey(scope.serverUrl, { id: user },
    'https://push.example.org'), 'pause and event choices stay with the household whatever the relay');
  await relay.savePushRelay(null, async () => {});
  assert.equal(relay.activePushRelay(), 'https://push.example.org');
  assert.equal(storage.has('mealie_mobile.push_relay.v1'), false);
});

test('an installation left on an unreachable previous relay is revoked there later', async () => {
  const { relay, client, calls, scope, down } = harness('open');
  await relay.loadPushRelay();
  await client.savePushKey(scope, 'account');
  down.add('https://push.example.org');
  await relay.savePushRelay('https://push.example.net', () => client.revokeOtherPushKeys(scope));
  assert.equal(relay.activePushRelay(), 'https://push.example.net');
  down.clear();
  calls.length = 0;
  await client.revokeOtherPushKeys(scope, 'account');
  const retried = calls.find(call => call.method === 'DELETE');
  assert.ok(retried?.url.startsWith('https://push.example.org/'), 'retried on the relay that enrolled it');
  calls.length = 0;
  await client.revokeOtherPushKeys(scope, 'account');
  assert.equal(calls.some(call => call.method === 'DELETE'), false, 'forgotten once revoked');
});
