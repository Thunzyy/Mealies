import assert from 'node:assert/strict';
import test from 'node:test';
import { CATALOGUE_SOURCE_KEY, entriesFor, loadCatalogueSource, normalizeCustomOrigin, saveCatalogueSource, sourceOrigin } from '../src/lib/catalogue/source';

function memory(initial?: string) {
  const data = new Map<string, string>(initial === undefined ? [] : [[CATALOGUE_SOURCE_KEY, initial]]);
  return { getItem: async (key: string) => data.get(key) ?? null, setItem: async (key: string, value: string) => { data.set(key, value); } };
}

test('normalizes typed addresses', () => {
  assert.equal(normalizeCustomOrigin('cms.example.com'), 'https://cms.example.com');
  assert.equal(normalizeCustomOrigin(' https://cms.example.com/ '), 'https://cms.example.com');
  assert.equal(normalizeCustomOrigin('http://cms.example.com'), null);
  assert.equal(normalizeCustomOrigin('https://cms.example.com/api'), null);
  assert.equal(normalizeCustomOrigin(''), null);
});

test('stored source round-trips and falls back to public', async () => {
  const storage = memory();
  assert.deepEqual(await loadCatalogueSource(storage), { kind: 'public' });
  await saveCatalogueSource(storage, { kind: 'custom', origin: 'https://a.test' });
  assert.deepEqual(await loadCatalogueSource(storage), { kind: 'custom', origin: 'https://a.test' });
  assert.deepEqual(await loadCatalogueSource(memory('not json')), { kind: 'public' });
  assert.deepEqual(await loadCatalogueSource(memory('{"kind":"custom","origin":"http://a.test"}')), { kind: 'public' });
  assert.deepEqual(await loadCatalogueSource(memory('{"kind":"other"}')), { kind: 'public' });
});

test('custom source replaces the public origin', () => {
  assert.equal(sourceOrigin({ kind: 'custom', origin: 'https://a.test' }, 'https://catalogue.example.org'), 'https://a.test');
  assert.equal(sourceOrigin({ kind: 'public' }, 'https://catalogue.example.org'), 'https://catalogue.example.org');
  assert.equal(sourceOrigin({ kind: 'public' }, null), null);
});

test('entries belong to their origin', () => {
  assert.deepEqual(entriesFor('https://b.test', { origin: 'https://a.test', entries: [1] }), []);
  assert.deepEqual(entriesFor('https://a.test', { origin: 'https://a.test', entries: [1] }), [1]);
  assert.deepEqual(entriesFor(null, { origin: 'https://a.test', entries: [1] }), []);
});
