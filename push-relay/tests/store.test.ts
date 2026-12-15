import test from 'node:test';
import assert from 'node:assert/strict';
import { PushStore, type Caller } from '../src/store.ts';
import { backends, pushToken, uuid } from './helpers.ts';

const now = Date.UTC(2026, 11, 9, 12);
const alex: Caller = { id: uuid(1), channel: 'v:house', manager: true };
const sam: Caller = { id: uuid(2), channel: 'v:house', manager: false };
const enroll = (n: number, activate = true, events?: Record<string, boolean>) =>
  ({ token: pushToken(n), language: 'fr' as const, activate, events });
const event = (id: number, kind: 'recipeCreated' | 'shoppingItemAdded' | 'memberJoined' = 'shoppingItemAdded') => ({
  id: uuid(100 + id), kind,
  target: kind === 'shoppingItemAdded' ? { screen: 'shopping' as const, listId: uuid(50) }
    : kind === 'recipeCreated' ? { screen: 'recipes' as const, slug: 'tarte' } : { screen: 'settings' as const },
  occurredAt: now,
});

for (const [name, open] of backends) {
  test(name + ': legacy choices survive retirement and all off stays off', async () => {
    const store = new PushStore(await open());
    await store.register('old', sam, enroll(1), now);
    const saved = { shoppingListUpdated: true, tagDeleted: false, recipeCreated: false, shoppingItemAdded: false };
    await store.db.prepare('UPDATE devices SET events = ? WHERE id = ?').bind(JSON.stringify(saved), 'old').run();
    const flags = (await store.device('old'))!.events;
    assert.equal('shoppingListUpdated' in flags, false);
    assert.ok(Object.values(flags).every(enabled => !enabled));
    await store.update('old', sam, { kind: 'mealCreated', enabled: true });
    assert.equal((await store.device('old'))?.events.shoppingListCreated, false);
    assert.equal((await store.device('old'))?.events.mealCreated, true);
  });

  test(`${name}: registration rules`, async () => {
    const store = new PushStore(await open());
    assert.equal(await store.register('a', sam, enroll(1, false), now), 'conflict', 'cannot renew an unknown device');
    assert.equal(await store.register('a', sam, enroll(1), now), 'ok');
    const device = await store.device('a');
    assert.deepEqual(device?.events, { recipeCreated: true, shoppingItemAdded: true, shoppingItemDeleted: true,
      shoppingListCreated: true, shoppingListDeleted: true, mealCreated: true, mealDeleted: true });
    assert.equal(await store.register('a', alex, enroll(1), now), 'conflict', 'another user cannot take the id');
    assert.equal(await store.register('b', alex, enroll(1), now), 'conflict', 'a token cannot move to another user');
    assert.equal(await store.register('c', sam, enroll(1), now + 1), 'ok', 'own token moves to a new id');
    assert.equal(await store.device('a'), null);
    assert.equal(await store.register('a', sam, enroll(3), now), 'conflict', 'a replaced id stays revoked');
    await store.revoke('c', now);
    assert.equal(await store.register('c', sam, enroll(1), now), 'conflict', 'a revoked id cannot come back');
  });

  test(`${name}: memberJoined only for managers, flags kept on renewal`, async () => {
    const store = new PushStore(await open());
    await store.register('m', alex, enroll(1, true, { memberJoined: true }), now);
    await store.register('n', sam, enroll(2, true, { memberJoined: true }), now);
    assert.equal((await store.device('m'))?.events.memberJoined, true);
    assert.equal((await store.device('n'))?.events.memberJoined, undefined);
    assert.equal(await store.update('n', sam, { kind: 'memberJoined', enabled: true }), false);
    assert.equal(await store.update('n', sam, { kind: 'recipeCreated', enabled: false }), true);
    assert.equal(await store.register('n', sam, enroll(2, false), now + 5), 'ok');
    assert.equal((await store.device('n'))?.events.recipeCreated, false, 'renewal keeps preferences');
    assert.equal(await store.update('n', sam, { enabled: false }), true);
    assert.equal(await store.register('n', sam, enroll(2, false), now + 6), 'conflict', 'a paused device is not renewed');
  });

  test(`${name}: an installation follows its phone to another channel`, async () => {
    const store = new PushStore(await open());
    const household: Caller = { ...sam, channel: 'o:house' };
    assert.equal(await store.register('n', household, enroll(2), now), 'ok');
    const previous = await store.device('n');
    assert.ok(previous && await store.enqueueTest(previous, now));
    assert.equal(await store.register('n', sam, enroll(2), now + 5), 'ok', 'same secret, same user, verified now');
    assert.deepEqual(await store.claim('queued', now + 5), [], 'pending notifications do not follow the installation');
    assert.equal((await store.device('n'))?.channel, sam.channel);
    assert.equal(await store.register('n', { ...alex, channel: 'o:house' }, enroll(2), now + 6), 'conflict',
      'another user cannot take the installation');
  });

  test(`${name}: channel holds at most 64 devices`, async () => {
    const store = new PushStore(await open());
    for (let n = 0; n < 64; n++) assert.equal(await store.register('d' + n, { ...sam, id: uuid(200 + n) }, enroll(300 + n), now), 'ok');
    assert.equal(await store.register('extra', sam, enroll(999), now), 'full');
  });

  test(`${name}: client events reach other members once`, async () => {
    const store = new PushStore(await open());
    await store.register('l', alex, enroll(1, true, { memberJoined: true }), now - 10);
    await store.register('c', sam, enroll(2), now - 10);
    await store.register('x', { ...sam, id: uuid(9) }, enroll(3), now - 10);
    await store.register('o', { ...sam, channel: 'o:house' }, enroll(4), now - 10);
    const members = new Map([[alex.id, { manager: true }], [sam.id, { manager: false }]]);
    assert.equal(await store.acceptEvent(alex, members, event(1), now), 1, 'only Sam: author, non-member and other channel skipped');
    assert.equal(await store.acceptEvent(alex, members, event(1), now), 0, 'duplicate event id');
    assert.equal(await store.acceptEvent(sam, members, event(2, 'memberJoined'), now), 1, 'Alex manages the household');
    assert.equal(await store.acceptEvent(alex, members, { ...event(3), occurredAt: now - 16 * 60_000 }, now), 0, 'too old');
    const jobs = await store.claim('queued', now);
    assert.deepEqual(jobs.map(job => job.device_id).sort(), ['c', 'l']);
    assert.deepEqual(await store.claim('queued', now), [], 'claimed jobs are not handed out twice');
    const device = await store.device('c');
    const job = jobs.find(item => item.device_id === 'c')!;
    assert.deepEqual(await store.message(device!, job.id, now), { screen: 'shopping', listId: uuid(50) });
    assert.equal(await store.message((await store.device('l'))!, job.id, now), null, 'another device cannot open it');
  });

  test(`${name}: open channel fan-out has no membership and no memberJoined`, async () => {
    const store = new PushStore(await open());
    const a: Caller = { id: uuid(1), channel: 'o:house', manager: false };
    const b: Caller = { id: uuid(2), channel: 'o:house', manager: false };
    await store.register('a', a, enroll(1, true, { memberJoined: true }), now - 10);
    await store.register('b', b, enroll(2), now - 10);
    assert.equal(await store.acceptEvent(a, null, event(1), now), 1);
    assert.equal(await store.acceptEvent(b, null, event(2, 'memberJoined'), now), 0);
  });

  test(`${name}: retries, tickets, stale claims and pruning`, async () => {
    const store = new PushStore(await open());
    await store.register('c', sam, enroll(2), now - 10);
    await store.acceptEvent(alex, null, event(1), now);
    const [job] = await store.claim('queued', now);
    await store.retry(job, now);
    assert.deepEqual(await store.claim('queued', now + 29_000), []);
    const [again] = await store.claim('queued', now + 30_000);
    assert.equal(again.attempts, 1);
    assert.deepEqual(await store.claim('queued', now + 100_000), [], 'still claimed');
    const [stale] = await store.claim('queued', now + 30_000 + 601_000);
    assert.equal(stale.id, job.id, 'a stale claim returns to the queue');
    await store.accepted(job.id, pushToken(2), 'ticket-1', now);
    assert.deepEqual(await store.claim('ticket', now + 14 * 60_000), []);
    const [ticket] = await store.claim('ticket', now + 15 * 60_000);
    assert.equal(ticket.ticket, 'ticket-1');
    await store.settle(job.id, 'done');
    await store.invalidate('c', pushToken(2));
    assert.equal((await store.device('c'))?.enabled, false);
    await store.prune(now + 46 * 86_400_000);
    assert.equal(await store.device('c'), null);
  });

  test(`${name}: test notification once a minute`, async () => {
    const store = new PushStore(await open());
    await store.register('c', sam, enroll(2), now);
    assert.equal(await store.enqueueTest((await store.device('c'))!, now), true);
    assert.equal(await store.enqueueTest((await store.device('c'))!, now + 30_000), false);
    const [job] = await store.claim('queued', now);
    assert.equal(job.kind, 'test');
  });

  test(`${name}: instance mode cache lasts one hour`, async () => {
    const store = new PushStore(await open());
    await store.saveInstanceMode('i', 'open', now, 60 * 60_000);
    assert.equal(await store.instanceMode('i', now + 59 * 60_000), 'open');
    assert.equal(await store.instanceMode('i', now + 61 * 60_000), null);
  });
}
