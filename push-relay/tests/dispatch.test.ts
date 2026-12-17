import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { tick, type ExpoMessage, type ExpoStatus, type PushTransport } from '../src/dispatch.ts';
import { PushStore, type Caller } from '../src/store.ts';
import { openSqlite } from '../src/sqlite-db.ts';
import { sha256 } from '../src/instance.ts';
import { tripRecipientInput } from '../../src/lib/push/contract.ts';
import { pushToken, uuid } from './helpers.ts';

const start = Date.UTC(2026, 11, 9, 12);
const author: Caller = { id: uuid(1), channel: 'o:house', manager: false };

async function setup(devices = 1) {
  const store = new PushStore(await openSqlite(':memory:'));
  for (let n = 0; n < devices; n++) {
    await store.register('d' + n, { ...author, id: uuid(10 + n) }, { token: pushToken(n), language: 'fr', activate: true }, start - 1000);
  }
  const sent: ExpoMessage[][] = [];
  const receiptCalls: string[][] = [];
  const transport: PushTransport & { tickets: (messages: ExpoMessage[]) => ExpoStatus[]; receipt: ExpoStatus } = {
    tickets: messages => messages.map((_, index) => ({ status: 'ok', id: 'ticket-' + sent.length + '-' + index })),
    receipt: { status: 'ok' },
    async send(messages) { sent.push(messages); return this.tickets(messages); },
    async receipts(ids) { receiptCalls.push(ids); return Object.fromEntries(ids.map(id => [id, this.receipt])); },
  };
  const event = (n: number, at = start) => store.acceptEvent(author, null, {
    id: uuid(100 + n), kind: 'shoppingItemAdded', target: { screen: 'shopping' }, occurredAt: at,
  }, at);
  return { store, transport, sent, receiptCalls, event };
}

test('the lock screen names the actor, item and list, then drops the preview after Expo accepts it', async () => {
  const { store, transport, sent } = await setup();
  const destination = { screen: 'shopping', listId: uuid(51) } as const;
  await store.acceptEvent(author, null, {
    id: uuid(114), kind: 'shoppingItemAdded', target: destination, occurredAt: start,
    preview: { actor: 'Camille', name: 'Lait', list: 'Marché' },
  }, start);
  await tick(store, transport, start);
  const [message] = sent[0];
  assert.equal(message.title, 'Camille a ajouté un article à Marché');
  assert.equal(message.body, 'Lait');
  assert.doesNotMatch(JSON.stringify(message.data), /Camille|Marché|Lait/);
  const row = await store.db.prepare('SELECT target FROM messages').first<{ target: string }>();
  assert.deepEqual(JSON.parse(row!.target), destination);
});

test('the recipient language controls titles and actions, keeping recipe names and civil dates', async () => {
  const { store, transport, sent } = await setup();
  await store.db.prepare("UPDATE devices SET language = 'en'").run();
  await store.acceptEvent(author, null, {
    id: uuid(120), kind: 'mealDeleted', target: { screen: 'planning', date: '2026-12-20' }, occurredAt: start,
    preview: { actor: 'Sam', name: 'Crêpes' },
  }, start);
  await store.acceptEvent(author, null, {
    id: uuid(121), kind: 'recipeCreated', target: { screen: 'recipes', slug: 'crepes' }, occurredAt: start,
    preview: { actor: 'Sam', name: 'Crêpes' },
  }, start);
  await tick(store, transport, start);
  const meal = sent[0].find(message => message.channelId === 'mealie-planning')!;
  const recipe = sent[0].find(message => message.channelId === 'mealie-recipes')!;
  assert.equal(meal.title, 'Dec 20: Sam removed a meal');
  assert.equal(meal.body, 'Crêpes');
  assert.equal(recipe.title, 'Sam added a recipe');
  assert.equal(recipe.body, 'Crêpes');
});

test('shopping trip alerts are opt-in, localized, and keep display names out of navigation', async () => {
  const { store, transport, sent } = await setup(2);
  const kinds = ['shoppingItemAssigned', 'shoppingItemUnassigned', 'shoppingItemCollected', 'shoppingItemReturned'] as const;
  const destination = { screen: 'shopping', listId: uuid(51) } as const;
  const recipient = { ...author, id: uuid(10) };
  await store.update('d0', recipient, { kinds: [...kinds], enabled: true });
  await store.update('d1', { ...author, id: uuid(11) }, { kinds: [...kinds], enabled: true });
  for (const [index, kind] of kinds.entries()) {
    await store.acceptEvent(author, null, {
      id: uuid(700 + index), kind, target: destination, occurredAt: start,
      tripRecipients: [await sha256(tripRecipientInput(uuid(700 + index), recipient.id))],
      preview: { actor: 'Camille', name: 'Lait', list: 'Marché', assignee: index < 2 ? 'Sam' : undefined },
    }, start);
  }
  await tick(store, transport, start);
  assert.deepEqual(sent.flat().map(message => message.title).sort(), [
    'Camille a attribué un article à Sam', 'Camille a retiré un article à Sam',
    'Camille a mis un article dans le panier', 'Camille a sorti un article du panier',
  ].sort());
  for (const message of sent.flat()) {
    assert.equal(message.to, pushToken(0));
    assert.equal(message.body, 'Lait · Marché');
    assert.doesNotMatch(JSON.stringify(message.data), /Camille|Sam|Marché|Lait/);
  }
});

test('a direct move between shoppers sends one reassignment with the assignment preference alone', async () => {
  const { store, transport, sent } = await setup();
  const recipient = { ...author, id: uuid(10) };
  await store.update('d0', recipient, { kind: 'shoppingItemAssigned', enabled: true });
  const id = uuid(809);
  const moved: Parameters<typeof store.acceptEvent>[2] = {
    id, kind: 'shoppingItemAssigned', target: { screen: 'shopping', listId: uuid(51) }, occurredAt: start,
    tripRecipients: [await sha256(tripRecipientInput(id, recipient.id))],
    preview: { actor: 'Camille', assignee: 'Sam', reassigned: true, name: 'Lait', list: 'Marché' },
  };
  assert.equal(await store.acceptEvent(author, null, moved, start), 1);
  assert.equal(await store.acceptEvent(author, null, moved, start), 0);
  await tick(store, transport, start);
  assert.equal(sent.flat().length, 1);
  assert.equal(sent[0][0].title, 'Camille a réattribué un article à Sam');
  assert.equal(sent[0][0].body, 'Lait · Marché');
});

test('missing trip recipients, disabled preferences and nonmembers never receive a trip alert', async () => {
  const { store, transport, sent } = await setup();
  const recipient = { ...author, id: uuid(10) };
  const event = { id: uuid(810), kind: 'shoppingItemCollected', target: { screen: 'shopping', listId: uuid(51) }, occurredAt: start } as const;
  const digest = await sha256(tripRecipientInput(event.id, recipient.id));
  assert.equal(await store.acceptEvent(author, null, { ...event, tripRecipients: [digest] }, start), 0);
  await store.update('d0', recipient, { kind: event.kind, enabled: true });
  assert.equal(await store.acceptEvent(author, null, { ...event, id: uuid(811) }, start), 0);
  const id = uuid(812);
  assert.equal(await store.acceptEvent(author, new Map(), {
    ...event, id, tripRecipients: [await sha256(tripRecipientInput(id, recipient.id))],
  }, start), 0);
  await tick(store, transport, start);
  assert.equal(sent.length, 0);
});

test('a stale job from another channel is discarded before delivery', async () => {
  const { store, transport, sent, event } = await setup();
  await event(1);
  await store.db.prepare("UPDATE devices SET channel = 'o:new' WHERE id = 'd0'").run();
  await tick(store, transport, start);
  assert.equal(sent.length, 0);
  assert.equal((await store.db.prepare('SELECT state FROM messages').first<{ state: string }>())?.state, 'dead');
});

test('sends generic copy, then checks the receipt fifteen minutes later', async () => {
  const { store, transport, sent, receiptCalls, event } = await setup();
  await event(1);
  await tick(store, transport, start);
  assert.equal(sent.length, 1);
  const [message] = sent[0];
  assert.equal(message.to, pushToken(0));
  assert.equal(message.title, 'Article ajouté');
  assert.equal(message.channelId, 'mealie-shopping');
  assert.equal(message.data.installation, 'd0');
  assert.equal(message.collapseId, message.data.message);
  await tick(store, transport, start + 14 * 60_000);
  assert.equal(receiptCalls.length, 0);
  await tick(store, transport, start + 15 * 60_000);
  assert.deepEqual(receiptCalls, [['ticket-1-0']]);
  assert.equal((await store.db.prepare('SELECT state FROM messages').first<{ state: string }>())?.state, 'done');
});

test('sends at most 100 messages per Expo request', async () => {
  const { store, transport, sent, event } = await setup(64);
  for (let n = 0; n < 2; n++) await event(n);
  await tick(store, transport, start);
  assert.deepEqual(sent.map(batch => batch.length), [100, 28]);
});

test('a device Expo no longer knows is disabled', async () => {
  const { store, transport, event } = await setup();
  transport.tickets = messages => messages.map(() => ({ status: 'error', details: { error: 'DeviceNotRegistered' } }));
  await event(1);
  await tick(store, transport, start);
  const device = await store.device('d0');
  assert.equal(device?.enabled, false);
  assert.equal(device?.token, null);
});

test('rate limits and failures retry, expired authorisations die', async () => {
  const { store, transport, sent, event } = await setup();
  transport.tickets = messages => messages.map(() => ({ status: 'error', details: { error: 'MessageRateExceeded' } }));
  await event(1);
  await tick(store, transport, start);
  transport.tickets = messages => messages.map(() => ({ status: 'ok', id: 'later' }));
  await tick(store, transport, start + 30_000);
  assert.equal(sent.length, 2, 'retried after 30 s');
  const { store: other, transport: failing, sent: none, event: late } = await setup();
  failing.send = async () => { throw new Error('offline'); };
  await late(2);
  for (const at of [0, 0.5, 1.5, 3.5, 7.5]) await tick(other, failing, start + at * 60_000);
  failing.send = async messages => { none.push(messages); return messages.map(() => ({ status: 'ok', id: 'late' })); };
  await tick(other, failing, start + 15.5 * 60_000);
  assert.equal(none.length, 1, 'an Expo outage of several minutes is retried');
  const { store: expired, transport: down, sent: never, event: old } = await setup();
  down.send = async () => { throw new Error('offline'); };
  await old(3);
  for (const at of [0, 0.5, 1.5, 3.5, 7.5]) await tick(expired, down, start + at * 60_000);
  down.send = async messages => { never.push(messages); return []; };
  await tick(expired, down, start + 31 * 60_000);
  assert.equal(never.length, 0);
  assert.equal((await expired.db.prepare('SELECT state FROM messages').first<{ state: string }>())?.state, 'dead',
    'not sent within its thirty-minute window');
});

test('concurrent ticks send each message once', async () => {
  const { store, transport, sent, event } = await setup(3);
  await event(1);
  await Promise.all([tick(store, transport, start), tick(store, transport, start)]);
  assert.equal(sent.flat().length, 3);
});

test('shopping previews use the list, action and an unquoted item on its own line',async()=>{
  const {store,transport,sent}=await setup();
  await store.db.prepare("UPDATE devices SET language='en'").run();
  await store.acceptEvent(author,null,{
    id:uuid(143),kind:'shoppingItemAdded',target:{screen:'shopping',listId:uuid(51)},occurredAt:start,
    preview:{actor:'Morgan',name:'chicken breast',list:'Groceries'},
  },start);
  await tick(store,transport,start);
  assert.equal(sent[0][0].title,'Morgan added an item to Groceries');
  assert.equal(sent[0][0].body,'chicken breast');
});

test('iOS communication banners include the action while keeping the sender key stable', async () => {
  const { store, transport, sent } = await setup();
  const target = { screen: 'shopping', listId: uuid(51) } as const;
  const preview = { actor: 'Camille', name: 'Concombre', list: 'Marché' };
  const events = [
    ['shoppingItemAdded', 'Camille a ajouté un article à Marché'],
    ['shoppingItemDeleted', 'Camille a retiré un article de Marché'],
  ] as const;
  for (const [index, [kind, title]] of events.entries()) {
    await store.acceptEvent(author, null, {
      id: uuid(150 + index), kind, target, preview, avatar: readFileSync(new NodeURL('./thumbnail.jpg', import.meta.url)).toString('base64'), occurredAt: start,
    }, start, 'https://push.example.org');
    await tick(store, transport, start);
    const message = sent[index][0];
    assert.equal(message.title, title);
    assert.equal(message.data.sender?.name, title);
    assert.equal(message.body, preview.name);
    assert.match(message.data.sender!.avatar, /\.jpg$/);
  }
  assert.equal(sent[0][0].data.sender?.key, sent[1][0].data.sender?.key);
});
