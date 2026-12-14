import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CATALOGUE_ORIGIN, parsePublishedCatalogue, fetchCatalogue, contributeCatalogueItem } from '../src/lib/catalogue/client';
import { catalogueOrigin } from '../shared/catalogue-contract/origin';
import { catalogueIngredientName } from '../src/lib/catalogue/ingredientName';
import { findPhoto } from '../shared/catalogue-contract/photoCatalogue';

test('freeform image lookup removes only explicit amounts, retains modifiers and alternatives', () => {
  for (const line of ['100g plain flour', '100 g farine', '100 g Mehl', '1/2 kg de farine', '½ kg flour']) {
    assert.equal(findPhoto('food', catalogueIngredientName(line)), 'flour');
  }
  assert.equal(findPhoto('food', catalogueIngredientName('2 large eggs')), 'egg');
  for (const line of ['100g almond flour', '2 cups almond flour', '1 tbsp sunflower or vegetable oil', '1 or 2 eggs', '100xyz flour']) {
    assert.equal(findPhoto('food', catalogueIngredientName(line)), undefined);
  }
  assert.equal(catalogueIngredientName('7up'), '7up');
});

test('catalogue configuration accepts HTTPS origins and only explicit local development HTTP', () => {
  assert.equal(catalogueOrigin('https://catalogue.example'), 'https://catalogue.example');
  for (const url of ['http://catalogue.example', 'https://user:secret@catalogue.example', 'https://catalogue.example/path', 'https://catalogue.example?token=x']) assert.equal(catalogueOrigin(url), null);
  assert.equal(catalogueOrigin('http://127.0.0.1:8787', true), 'http://127.0.0.1:8787');
  assert.equal(catalogueOrigin('http://127.0.0.1:8787'), null);
});

test('catalogue fetch validates publications and never sends Mealie credentials', async () => {
  const oldFetch = globalThis.fetch;
  const manifest = { schemaVersion: 1 as const, revision: 4, publishedAt: new Date().toISOString(), entries: [] };
  try {
    globalThis.fetch = async (_url, options) => {
      assert.equal(options?.credentials, 'omit');
      assert.equal(new Headers(options?.headers).get('Authorization'), null);
      assert.equal(new Headers(options?.headers).get('If-None-Match'), '"catalogue-4"');
      return new Response(null, { status: 304 });
    };
    assert.equal(await fetchCatalogue('https://catalogue.example', manifest, new AbortController().signal), manifest);
    globalThis.fetch = async () => Response.json({ ...manifest, revision: 3 });
    await assert.rejects(fetchCatalogue('https://catalogue.example', manifest, new AbortController().signal));
    assert.throws(() => parsePublishedCatalogue({ ...manifest, schemaVersion: 2 }));
    await assert.rejects(contributeCatalogueItem('https://catalogue.example', { name: 'farine', language: 'fr', consent: true, serverUrl: 'private' }, new AbortController().signal));
  } finally { globalThis.fetch = oldFetch; }
});

test('a tool indexing request sends only its kind, name, language and consent; older food requests still omit kind', async () => {
  const oldFetch = globalThis.fetch;
  const signal = new AbortController().signal;
  const origin = 'https://catalogue.example';
  const requests: object[] = [];
  try {
    globalThis.fetch = async (url, init) => {
      assert.equal(url, origin + '/api/contributions');
      assert.equal(init?.method, 'POST');
      assert.equal(init?.credentials, 'omit');
      assert.equal(init?.redirect, 'error');
      assert.equal(init?.signal, signal);
      assert.deepEqual([...new Headers(init?.headers)], [['content-type', 'application/json']]);
      requests.push(JSON.parse(String(init?.body)));
      return Response.json({ accepted: true }, { status: 202 });
    };
    const tool = { kind: 'tool', name: 'Fouet', language: 'fr', consent: true };
    const food = { name: 'Crème', language: 'fr', consent: true };
    await contributeCatalogueItem(origin, { ...tool, name: ' Fouet ' }, signal);
    await contributeCatalogueItem(origin, food, signal);
    await assert.rejects(contributeCatalogueItem(origin, { ...tool, photo: 'file:///test' }, signal));
    await assert.rejects(contributeCatalogueItem(origin, { ...tool, consent: false }, signal));
    assert.deepEqual(requests, [tool, food]);
    globalThis.fetch = async () => new Response(null, { status: 429 });
    await assert.rejects(contributeCatalogueItem(origin, tool, signal), /rate-limit/);
    globalThis.fetch = async () => Response.json({ accepted: false }, { status: 202 });
    await assert.rejects(contributeCatalogueItem(origin, tool, signal), /contribution-unavailable/);
  } finally { globalThis.fetch = oldFetch; }
});

test('the app reads and proposes through the Access-protected CMS domain', () => {
  // The default catalogue is served on a custom domain; its workers.dev address is disabled.
  assert.equal(DEFAULT_CATALOGUE_ORIGIN, 'https://mealie-cms.pgnrd.fr');
  assert.equal(catalogueOrigin(DEFAULT_CATALOGUE_ORIGIN), DEFAULT_CATALOGUE_ORIGIN);
});
