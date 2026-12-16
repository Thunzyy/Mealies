import { deflateSync, crc32 } from 'node:zlib';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRelay } from '../src/relay.ts';
import { PushStore } from '../src/store.ts';
import { openSqlite } from '../src/sqlite-db.ts';
import { sha256, type MealieFetch } from '../src/instance.ts';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { tick, type ExpoMessage } from '../src/dispatch.ts';
import { deliveryLifetime } from '../src/store.ts';
import { backends, pushToken, uuid } from './helpers.ts';

const publicUrl = 'https://mealie.example.com';
const lanUrl = 'http://192.168.42.2:9000';
const group = uuid(10);
const household = uuid(20);
const part = (n: number) => uuid(n).replace('-4000-', '-8000-');
const alex = { fullName: 'Alex', id: uuid(1), groupId: group, householdId: household, admin: true };
const sam = { id: uuid(2), groupId: group, householdId: household, admin: false };
const tokens = new Map([['alex-token', alex], ['sam-token', sam]]);

async function setup(open = () => openSqlite(':memory:')) {
  let now = Date.UTC(2026, 11, 9, 12);
  const store = new PushStore(await open());
  const mealieCalls: { url: string; token?: string }[] = [];
  const mealie: MealieFetch = async (url, token) => {
    mealieCalls.push({ url, token });
    if (!url.startsWith(publicUrl)) throw new Error('unreachable');
    if (url.endsWith('/api/app/about')) return { status: 200, body: { version: 'v3.17.0' } };
    const user = token ? tokens.get(token) : undefined;
    if (!user) return { status: 401, body: null };
    if (url.endsWith('/api/users/self')) return { status: 200, body: user };
    return { status: 200, body: { items: [alex, sam], total: 2 } };
  };
  let kicks = 0;
  const handle = createRelay({ store, mealie, now: () => now, background: () => { kicks++; } });
  const call = async (method: string, route: string, options: {
    instance?: string; key?: string; token?: string; open?: { user: string; group?: string; household?: string }; body?: unknown;
    address?: string;
  } = {}) => {
    const headers = new Headers();
    if (options.address) headers.set('CF-Connecting-IP', options.address);
    if (options.instance !== undefined) headers.set('X-Mealie-Instance', options.instance);
    if (options.key) headers.set('X-Mealie-Push-Key', options.key);
    if (options.token) headers.set('Authorization', 'Bearer ' + options.token);
    if (options.open) {
      headers.set('X-Mealie-Group', options.open.group ?? part(10));
      headers.set('X-Mealie-Household', options.open.household ?? part(20));
      headers.set('X-Mealie-User', options.open.user);
    }
    if (options.body !== undefined) headers.set('Content-Type', 'application/json');
    const response = await handle(new Request('https://relay.test/api/mobile-push/v1/' + route, {
      method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }));
    // SAFETY: tests read relay answers field by field; each assertion states the expected shape.
    return { status: response.status, body: response.status === 204 ? null : await response.json() as any };
  };
  return { store, call, handle, mealieCalls, kicks: () => kicks, advance: (ms: number) => { now += ms; }, now: () => now };
}

const enroll = (n: number) => ({ token: pushToken(n), language: 'fr', activate: true });
const shoppingEvent = (n: number, now: number) => ({
  id: uuid(100 + n), kind: 'shoppingItemAdded', target: { screen: 'shopping', listId: uuid(50) }, occurredAt: now,
});

test('health and availability report the mode', async () => {
  const { call } = await setup();
  assert.deepEqual((await call('GET', 'availability', { instance: publicUrl })).body, { version: 1, available: true, mode: 'verified', previews: true, photos: true, portraits: true });
  assert.deepEqual((await call('GET', 'availability', { instance: lanUrl })).body, { version: 1, available: true, mode: 'open', previews: true, photos: true, portraits: true });
  assert.deepEqual((await call('GET', 'availability', { instance: 'ftp://nope' })).body, { version: 1, available: false });
  assert.equal((await call('GET', 'status', {})).status, 404);
});

test('one PATCH updates a set of events together, rejects forbidden sets in full and keeps the device enabled', async () => {
  const { call } = await setup();
  const device = { instance: publicUrl, token: 'sam-token', key: crypto.randomUUID() };
  await call('PUT', 'installation', { ...device, body: enroll(2) });
  const patch = (kinds: string[], enabled: boolean) => call('PATCH', 'installation', { ...device, body: { kinds, enabled } });
  const kinds = ['mealCreated', 'recipeUpdated'];
  const on = await patch(kinds, true);
  assert.equal(on.status, 200);
  for (const kind of kinds) assert.equal(on.body.installation.events[kind], true);
  assert.equal((await patch(['recipeUpdated', 'memberJoined'], false)).status, 403);
  assert.equal((await patch([], false)).status, 400);
  const current = await call('GET', 'status', device);
  assert.deepEqual(current.body.installation.events, on.body.installation.events);
  const off = await patch(kinds, false);
  assert.equal(off.body.installation.enabled, true);
  assert.equal(off.body.installation.events.shoppingItemAdded, true);
  for (const kind of kinds) assert.equal(off.body.installation.events[kind], false);
});

test('verified mode: enrolment, preferences, test, fan-out and message opening', async () => {
  const { call, now, kicks, store } = await setup();
  const alexKey = crypto.randomUUID();
  const samKey = crypto.randomUUID();
  assert.equal((await call('GET', 'status', { instance: publicUrl })).status, 401, 'a token is required');
  assert.equal((await call('GET', 'status', { instance: publicUrl, token: 'wrong' })).status, 401);
  const empty = await call('GET', 'status', { instance: publicUrl, token: 'sam-token', key: samKey });
  assert.deepEqual(empty.body, { version: 1, available: true, householdManager: false, installation: null });
  const alexStatus = await call('PUT', 'installation', { instance: publicUrl, token: 'alex-token', key: alexKey, body: enroll(1) });
  assert.equal(alexStatus.status, 200);
  assert.equal(alexStatus.body.householdManager, true);
  const enrolled = await call('PUT', 'installation', { instance: publicUrl, token: 'sam-token', key: samKey, body: enroll(2) });
  assert.equal(enrolled.body.installation.enabled, true);
  assert.match(enrolled.body.installation.id, /^[a-f0-9]{64}$/);
  const patched = await call('PATCH', 'installation', { instance: publicUrl, token: 'sam-token', key: samKey,
    body: { kind: 'mealCreated', enabled: true } });
  assert.equal(patched.body.installation.events.mealCreated, true);
  assert.equal((await call('PATCH', 'installation', { instance: publicUrl, token: 'sam-token', key: samKey,
    body: { kind: 'memberJoined', enabled: true } })).status, 403);
  assert.equal((await call('PATCH', 'installation', { instance: publicUrl, token: 'alex-token', key: samKey,
    body: { enabled: false } })).status, 404, 'Alex cannot use Sam’s key');
  assert.equal((await call('POST', 'test', { instance: publicUrl, token: 'sam-token', key: samKey })).status, 202);
  assert.equal((await call('POST', 'test', { instance: publicUrl, token: 'sam-token', key: samKey })).status, 429);
  const sent = await call('POST', 'client-events', { instance: publicUrl, token: 'alex-token', body: {
    ...shoppingEvent(1, now()), preview: { actor: 'Wrong', name: 'Pears' },
  } });
  assert.deepEqual(sent.body, { queued: true });
  assert.equal(kicks(), 2, 'test and event start a dispatch at once');
  const jobs = await store.claim('queued', now());
  const job = jobs.find(item => item.kind === 'shoppingItemAdded')!;
  assert.ok(job, 'Sam receives Alex’s item');
  assert.deepEqual(JSON.parse(job.target).preview, { actor: 'Alex', name: 'Pears' });
  assert.equal(jobs.length, 2, 'the author is not notified');
  const opened = await call('GET', 'messages/' + job.id, { instance: publicUrl, token: 'sam-token', key: samKey });
  assert.deepEqual(opened.body, { screen: 'shopping', listId: uuid(50) });
  assert.equal((await call('GET', 'messages/' + job.id, { instance: publicUrl, token: 'alex-token', key: alexKey })).status, 404);
  assert.equal((await call('DELETE', 'installation', { instance: publicUrl, key: samKey })).status, 204);
  assert.equal((await call('GET', 'status', { instance: publicUrl, token: 'sam-token', key: samKey })).body.installation, null);
});

test('open mode uses household headers and never reads a token', async () => {
  const { call, now, store, mealieCalls } = await setup();
  const a = crypto.randomUUID();
  const b = crypto.randomUUID();
  const legacy = await call('GET', 'status', { instance: lanUrl, token: 'alex-token', key: a });
  assert.deepEqual(legacy.body, { version: 1, available: false, householdManager: false, installation: null },
    'an app without household headers is not served on an open instance');
  assert.equal((await call('PUT', 'installation', { instance: lanUrl, token: 'alex-token', key: a, body: enroll(1) })).status, 404);
  const first = await call('PUT', 'installation', { instance: lanUrl, key: a, token: 'alex-token', open: { user: alex.id }, body: enroll(1) });
  assert.equal(first.status, 200);
  assert.equal(first.body.householdManager, false);
  await call('PUT', 'installation', { instance: 'http://100.80.1.2:9000', key: b, open: { user: sam.id }, body: enroll(2) });
  assert.equal((await call('POST', 'client-events', { instance: lanUrl, open: { user: alex.id },
    body: { ...shoppingEvent(2, now()), kind: 'memberJoined', target: { screen: 'settings' } } })).status, 403);
  assert.equal((await call('POST', 'client-events', { instance: lanUrl, open: { user: alex.id }, body: shoppingEvent(1, now()) })).status, 202);
  const [job] = await store.claim('queued', now());
  assert.equal(job.device_id, (await call('GET', 'status', { instance: 'http://100.80.1.2:9000', key: b, open: { user: sam.id } }))
    .body.installation.id, 'a Tailscale member gets the LAN member’s event');
  assert.equal(mealieCalls.filter(entry => entry.token).length, 0, 'no token ever left the relay');
});

test('raw Mealie IDs no longer grant access to open channels', async () => {
  const { call, now } = await setup();
  const legacy = { instance: lanUrl, key: crypto.randomUUID(), open: { user: sam.id, group, household } };
  assert.equal((await call('GET', 'status', legacy)).body.available, false);
  assert.equal((await call('PUT', 'installation', { ...legacy, body: enroll(2) })).status, 404);
  assert.equal((await call('POST', 'client-events', { ...legacy, body: shoppingEvent(1, now()) })).status, 404);
});

test('open enrolment limits a single address across channels', async () => {
  const { call } = await setup();
  const add = (n: number) => call('PUT', 'installation', { instance: lanUrl, address: '203.0.113.7',
    key: crypto.randomUUID(), open: { user: uuid(n), household: part(n) }, body: enroll(n) });
  for (let n = 1; n <= 120; n++) assert.equal((await add(n)).status, 200);
  assert.equal((await add(121)).status, 429);
});

test('verified and open channels never mix', async () => {
  const { call, now, store } = await setup();
  await call('PUT', 'installation', { instance: lanUrl, key: crypto.randomUUID(), open: { user: uuid(9) }, body: enroll(9) });
  await call('PUT', 'installation', { instance: publicUrl, token: 'sam-token', key: crypto.randomUUID(), body: enroll(2) });
  await call('POST', 'client-events', { instance: publicUrl, token: 'alex-token', body: shoppingEvent(1, now()) });
  await call('POST', 'client-events', { instance: lanUrl, open: { user: uuid(8) }, body: shoppingEvent(2, now()) });
  const jobs = await store.claim('queued', now());
  assert.equal(jobs.length, 2);
  assert.deepEqual(new Set(jobs.map(job => job.channel)).size, 2, 'each event stays in its own namespace');
  for (const job of jobs) assert.equal((await store.device(job.device_id))?.channel, job.channel);
});

test('an installation can be revoked whatever the instance mode is now', async () => {
  const { call, store } = await setup();
  const key = crypto.randomUUID();
  await call('PUT', 'installation', { instance: publicUrl, token: 'sam-token', key, body: enroll(2) });
  await store.saveInstanceMode(await sha256(publicUrl), 'unavailable', Date.UTC(2026, 11, 9, 12), 60_000);
  assert.equal((await call('GET', 'status', { instance: publicUrl, token: 'sam-token', key })).status, 404);
  assert.equal((await call('DELETE', 'installation', { instance: publicUrl, key })).status, 204);
  assert.equal(await store.device(await sha256(JSON.stringify([publicUrl, key]))), null);
});

test('client events are limited per sender address too', async () => {
  const { call, now } = await setup();
  const handleWithAddress = async (user: number, n: number) => (await call('POST', 'client-events', { instance: lanUrl,
    open: { user: uuid(user), household: part(300 + n) }, address: '203.0.113.7', body: shoppingEvent(n, now()) })).status;
  for (let n = 0; n < 120; n++) assert.equal(await handleWithAddress(n, n), 202);
  assert.equal(await handleWithAddress(500, 500), 429, 'new channels do not reset the address quota');
});

test('client events are rate limited and bodies validated', async () => {
  const { call, now } = await setup();
  const open = { user: alex.id };
  for (let n = 0; n < 120; n++) assert.equal((await call('POST', 'client-events', { instance: lanUrl, open,
    body: shoppingEvent(n, now()) })).status, 202);
  assert.equal((await call('POST', 'client-events', { instance: lanUrl, open, body: shoppingEvent(121, now()) })).status, 429);
  assert.equal((await call('POST', 'client-events', { instance: lanUrl, open: { user: sam.id }, body: { nope: 1 } })).status, 400);
  assert.equal((await call('POST', 'client-events', { instance: lanUrl, open: { user: 'not-a-uuid' },
    body: shoppingEvent(1, now()) })).status, 404);
});

function transparentCutout() {
  const chunk = (kind: string, data: Buffer) => {
    const out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length);
    out.write(kind, 4);
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4);
    return out;
  };
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR',Buffer.from('00000040000000400806000000','hex')),
    chunk('IDAT',deflateSync(Buffer.alloc(64*(64*4+1)))), chunk('IEND',Buffer.alloc(0))]).toString('base64');
}

const photo = readFileSync(new NodeURL('./thumbnail.jpg', import.meta.url)).toString('base64');

for (const [name, open] of backends) {
  test(name + ': transparent item and sender travel separately and expire together', async () => {
    const { call, handle, store, now, advance } = await setup(open);
    const key = crypto.randomUUID();
    await call('PUT', 'installation', { instance: lanUrl, key, open: { user: sam.id }, body: enroll(0) });
    const event = { ...shoppingEvent(76, now()), avatar: photo, photo: transparentCutout(), preview: {actor:'Jo',name:'Lait'} };
    assert.equal((await call('POST','client-events',{instance:lanUrl,open:{user:alex.id},body:event})).status,202);
    const sent: ExpoMessage[] = [];
    await tick(store,{send:async messages=>{sent.push(...messages);return messages.map(()=>({status:'ok',id:crypto.randomUUID()}));},receipts:async()=>({})},now());
    assert.equal(sent.length,1);
    const avatar=sent[0].data.sender!.avatar, subject=sent[0].richContent!.image;
    assert.equal(sent[0].data.sender!.name, sent[0].title);
    assert.match(sent[0].title, /^Jo .+/);
    assert.match(sent[0].data.sender!.key,/^[a-f0-9]{64}$/);
    assert.match(subject,/\.png$/);
    assert.match(avatar,/\.jpg$/);
    for(const [url,mime,b64] of [[subject,'image/png',event.photo],[avatar,'image/jpeg',photo]]) {
      const response=await handle(new Request(url));
      assert.equal(response.headers.get('Content-Type'),mime);
      assert.equal(Buffer.from(await response.arrayBuffer()).toString('base64'),b64);
    }
    const row=await store.db.prepare('SELECT target FROM messages').first<{target:string}>();
    assert.doesNotMatch(row!.target,/portrait|photoUrl|preview/);
    advance(deliveryLifetime+1);
    for(const url of [avatar,subject])assert.equal((await handle(new Request(url))).status,404);
  });

  test(name + ': real relay flow uses one short-lived HTTPS JPEG for two recipients and keeps tap data opaque', async () => {
    const { call, handle, store, now, advance } = await setup(open);
    const key = crypto.randomUUID();
    for (const [n, deviceKey] of [key, crypto.randomUUID()].entries()) {
      assert.equal((await call('PUT', 'installation', { instance: lanUrl, key: deviceKey,
        open: { user: sam.id }, body: enroll(n) })).status, 200);
    }
    const event = { ...shoppingEvent(77, now()), photo, preview: { actor: 'Alex', name: 'Lait' } };
    assert.equal((await call('POST', 'client-events', { instance: lanUrl, open: { user: alex.id }, body: event })).status, 202);
    const sent: ExpoMessage[] = [];
    await tick(store, {
      send: async messages => { sent.push(...messages); return messages.map(() => ({ status: 'ok', id: crypto.randomUUID() })); },
      receipts: async () => ({}),
    }, now());
    assert.equal(sent.length, 2);
    const recipient = (await call('GET', 'status', { instance: lanUrl, open: { user: sam.id }, key })).body.installation;
    const message = sent.find(item => item.data.installation === recipient.id)!;
    assert.equal(message.mutableContent, true);
    assert.equal(message.title, 'Alex a ajouté un article');
    assert.equal(message.body, 'Lait');
    assert.equal(JSON.stringify(sent).includes(photo), false);
    assert.deepEqual(sent[0].richContent, sent[1].richContent);
    const url = message.richContent!.image;
    assert.match(url, /^https:\/\/relay\.test\/api\/mobile-push\/v1\/photos\/[a-f0-9-]{36}\.jpg$/);
    assert.ok(!JSON.stringify(message.data).includes('photos'));
    const response = await handle(new Request(url));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Content-Type'), 'image/jpeg');
    assert.match(response.headers.get('Cache-Control')!, /no-store/);
    assert.equal(Buffer.from(await response.arrayBuffer()).toString('base64'), photo);
    const opened = await call('GET', 'messages/' + message.data.message, { instance: lanUrl, open: { user: sam.id }, key });
    assert.deepEqual(opened.body, event.target);
    advance(deliveryLifetime);
    assert.equal((await handle(new Request(url))).status, 404);
    await store.prune(now());
    assert.equal(await store.db.prepare('SELECT id FROM notification_photos').first(), null);
  });
}

test('bad thumbnails cannot publish arbitrary files or suppress the text', async () => {
  const { call, store, now } = await setup();
  await call('PUT', 'installation', { instance: lanUrl, open: { user: sam.id }, key: crypto.randomUUID(), body: enroll(1) });
  const send = (photo: string) => call('POST', 'client-events', { instance: lanUrl,
    open: { user: alex.id }, body: { ...shoppingEvent(78, now()), photo } });
  assert.equal((await send('https://example.org/other.jpg')).status, 400);
  assert.equal((await send('A'.repeat(65_000))).status, 400);
  assert.equal((await send(btoa('not an image'))).status, 202);
  assert.equal((await store.claim('queued', now())).length, 1);
  assert.equal(await store.db.prepare('SELECT id FROM notification_photos').first(), null);
});
