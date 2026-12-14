import test from 'node:test';
import assert from 'node:assert/strict';
import { createAutoContributor, missingCatalogueItems, type ContributionItem } from '../src/lib/catalogue/autoContributeCore';
import type { CatalogueEntry } from '../shared/catalogue-contract/contract';
import { contributeCatalogueBatch } from '../src/lib/catalogue/client';

test('a batch carries only names, kinds and language, without any Mealie credential', async () => {
  const oldFetch = globalThis.fetch;
  try {
    let body = '';
    globalThis.fetch = async (url, options) => {
      assert.equal(String(url), 'https://catalogue.example.org/api/contributions');
      assert.equal(options?.credentials, 'omit');
      assert.equal(new Headers(options?.headers).get('Authorization'), null);
      body = String(options?.body);
      return Response.json({ accepted: true }, { status: 202 });
    };
    await contributeCatalogueBatch('https://catalogue.example.org', { language: 'fr', consent: true, items: [{ kind: 'food', name: 'Cardamome' }] }, new AbortController().signal);
    assert.deepEqual(JSON.parse(body), { items: [{ name: 'Cardamome', kind: 'food' }], language: 'fr', consent: true });
    await assert.rejects(contributeCatalogueBatch('https://catalogue.example.org', { language: 'fr', consent: true, items: [{ kind: 'food', name: 'Sel', foodId: 'private' }] }, new AbortController().signal));
    globalThis.fetch = async () => Response.json({ error: 'Trop de demandes.' }, { status: 429 });
    await assert.rejects(contributeCatalogueBatch('https://catalogue.example.org', { language: 'fr', consent: true, items: [{ kind: 'food', name: 'Sel' }] }, new AbortController().signal), /rate-limit/);
  } finally { globalThis.fetch = oldFetch; }
});

const published: CatalogueEntry[] = [{ id: 'buckwheat', kind: 'food', status: 'ready',
  translations: { fr: { label: 'Sarrasin', aliases: [] } },
  image: { hash: 'a'.repeat(64), provenance: 'ai', source: 'test', license: 'test' } }];

test('only foods and utensils that show no image are proposed, once per name', () => {
  const items = missingCatalogueItems({
    foods: ['Carrot', 'carotte', 'Sarrasin', 'Cardamome', 'cardamome ', '', 'x'.repeat(121)],
    tools: ['Poêle à crêpes', 'poele a crepes', 'Mandoline'],
  }, published, 'ready');
  // Carrot/carotte are bundled, Sarrasin is published: none of them is missing.
  assert.deepEqual(items, [{ kind: 'food', name: 'Cardamome' }, { kind: 'tool', name: 'Poêle à crêpes' }, { kind: 'tool', name: 'Mandoline' }]);
  assert.deepEqual(missingCatalogueItems({ foods: ['Cardamome'], tools: [] }, published, 'loading'), [], 'never guess before the catalogue is known');
  assert.deepEqual(missingCatalogueItems({ foods: ['Cardamome'], tools: [] }, published, 'unavailable'), []);
});

test('the automatic sender skips what this device already sent and retries what failed', async () => {
  const stored = new Map<string, string>();
  const storage = { getItem: async (key: string) => stored.get(key) ?? null, setItem: async (key: string, value: string) => { stored.set(key, value); } };
  const sent: { origin: string; language: string; items: ContributionItem[] }[] = [];
  let fail = false;
  const contributor = createAutoContributor(storage, async (origin, batch) => {
    sent.push({ origin, ...batch });
    if (fail) throw new Error('rate-limit');
  });
  const cardamom = { kind: 'food', name: 'Cardamome' } as const;
  const pan = { kind: 'tool', name: 'Poêle à crêpes' } as const;
  const origin = 'https://catalogue.example.org';

  assert.equal(await contributor.propose(origin, 'fr', [cardamom, pan]), 'sent');
  assert.equal(await contributor.propose(origin, 'fr', [{ kind: 'food', name: 'cardamome ' }, { kind: 'tool', name: 'Poele a crepes' }]), 'nothing');
  assert.equal(sent.length, 1);

  // Two recipes opened at once must not send the same new name twice.
  const tarragon = { kind: 'food', name: 'Estragon' } as const;
  await Promise.all([contributor.propose(origin, 'fr', [tarragon, cardamom]), contributor.propose(origin, 'fr', [tarragon])]);
  assert.deepEqual(sent.slice(1).map(batch => batch.items), [[tarragon]]);

  fail = true;
  const saffron = { kind: 'food', name: 'Safran' } as const;
  assert.equal(await contributor.propose(origin, 'fr', [saffron]), 'failed');
  fail = false;
  assert.equal(await contributor.propose(origin, 'fr', [saffron]), 'sent', 'a refused batch is retried next time');

  const many = missingCatalogueItems({ foods: Array.from({ length: 60 }, (_, index) => `Épice rare ${index}`), tools: [] }, [], 'ready');
  assert.equal(many.length, 60);
  const batches = sent.length;
  await contributor.propose(origin, 'fr', many); await contributor.propose(origin, 'fr', many);
  assert.deepEqual(sent.slice(batches).map(batch => batch.items.length), [40, 20], 'a long list advances within the server batch limit');
  assert.equal(await contributor.propose(origin, 'fr', many), 'nothing');

  assert.equal(await contributor.propose(origin, 'en', [cardamom]), 'sent', 'another language is another request');
  assert.equal(await contributor.propose('https://other.example', 'fr', [cardamom]), 'sent', 'another CMS has its own history');

  // The history survives an app restart, and a damaged history only causes a harmless resend.
  const restarted = createAutoContributor(storage, async (o, batch) => { sent.push({ origin: o, ...batch }); });
  const before = sent.length;
  assert.equal(await restarted.propose(origin, 'fr', [cardamom, saffron, tarragon]), 'nothing');
  stored.set(`catalogue:contributed:v1:${origin}`, '{not json');
  assert.equal(await restarted.propose(origin, 'fr', [cardamom]), 'sent');
  assert.equal(sent.length, before + 1);
});
