import assert from 'node:assert/strict';
import test from 'node:test';
import { createShoppingProductUsageStore, rankShoppingProducts, shoppingProductUsageKey } from '../src/lib/shoppingProductUsage';
import { buildShoppingProducts, filterShoppingProducts, type ShoppingProduct } from '../src/lib/shoppingProducts';

const key = shoppingProductUsageKey('https://synthetic.invalid', 'synthetic-user')!;
function memoryStorage() {
  const saved = new Map<string, string>();
  return { saved, getItem: async (name: string) => saved.get(name) ?? null, setItem: async (name: string, value: string) => { saved.set(name, value); } };
}

test('usage is isolated by server path and account without any token in its key', () => {
  assert.equal(shoppingProductUsageKey('HTTPS://SYNTHETIC.invalid/', 'synthetic-user'), key);
  assert.notEqual(shoppingProductUsageKey('https://synthetic.invalid/app', 'synthetic-user'), key);
  assert.notEqual(shoppingProductUsageKey('https://synthetic.invalid/App', 'synthetic-user'), shoppingProductUsageKey('https://synthetic.invalid/app', 'synthetic-user'));
  assert.notEqual(shoppingProductUsageKey('https://synthetic.invalid', 'other-user'), key);
  assert.equal(shoppingProductUsageKey('', 'synthetic-user'), null);
  assert.equal(shoppingProductUsageKey('https://synthetic.invalid', ''), null);
});

test('concurrent confirmed additions persist once each and survive a new store instance', async () => {
  const storage = memoryStorage(); const store = createShoppingProductUsageStore(storage);
  await Promise.all([store.record(key, 'Carotte', 1), store.record(key, 'Carotte', 2), store.record(key, 'Carotte', 3), store.record(key, 'Lait', 4)]);
  assert.deepEqual(await createShoppingProductUsageStore(storage).read(key), [
    { name: 'Carotte', count: 3, lastUsed: 3 }, { name: 'Lait', count: 1, lastUsed: 4 },
  ]);
  assert.deepEqual(await store.read(shoppingProductUsageKey('https://synthetic.invalid', 'other-user')), []);
});

test('opening or reading suggestions does not record usage, and invalid storage has a safe fallback', async () => {
  const storage = memoryStorage(); const store = createShoppingProductUsageStore(storage);
  assert.deepEqual(await store.read(key), []); assert.equal(storage.saved.size, 0);
  for (const invalid of ['broken-json', '{}', '[{"name":"Carotte","count":-1,"lastUsed":1}]']) {
    storage.saved.set(key, invalid); assert.deepEqual(await store.read(key), []);
  }
  await store.record(null, 'Carotte'); await store.record(key, '  ');
  assert.equal(storage.saved.get(key), '[{"name":"Carotte","count":-1,"lastUsed":1}]');
});

test('a failed local save does not poison later updates or another account', async () => {
  const storage = memoryStorage(); let fail = true;
  const store = createShoppingProductUsageStore({ ...storage, setItem: async (name, value) => {
    if (fail) throw new Error('Synthetic disk failure');
    await storage.setItem(name, value);
  } });
  await assert.rejects(store.record(key, 'Carotte', 1), /disk failure/);
  fail = false; await store.record(key, 'Carotte', 2);
  assert.deepEqual(await store.read(key), [{ name: 'Carotte', count: 1, lastUsed: 2 }]);
});

test('most used precedes recent use, with alphabetical order for unused articles and no source mutation', () => {
  const products = buildShoppingProducts('fr'); const before = structuredClone(products);
  const ranked = rankShoppingProducts(products, [{ name: 'Lait', count: 2, lastUsed: 10 }, { name: 'Carotte', count: 3, lastUsed: 1 }], 'fr');
  assert.equal(ranked[0].name.toLowerCase(), 'carotte'); assert.equal(ranked[1].name.toLowerCase(), 'lait');
  const unused = ranked.slice(2).map(item => item.name);
  assert.deepEqual(unused, [...unused].sort((a, b) => a.localeCompare(b, 'fr')));
  assert.deepEqual(products, before);
});

test('custom articles return in suggestions; matching labels collapse without merging aliases or changing server spelling', () => {
  const products: ShoppingProduct[] = [
    { id: 'curated', name: 'Carotte', aliases: ['carrot'], category: 'produce' },
    { id: 'server', name: 'carotte', aliases: ['carotte'], category: 'mealie' },
    { id: 'different', name: 'Carottes bio', aliases: ['Carotte'], category: 'mealie' },
  ];
  const ranked = rankShoppingProducts(products, [{ name: 'Papier cuisine personnel', count: 4, lastUsed: 1 }], 'fr');
  assert.equal(ranked[0].name, 'Papier cuisine personnel'); assert.equal(ranked.length, 3);
  assert.ok(ranked.some(item => item.name === 'carotte' && item.id === 'server'));
  assert.ok(ranked.some(item => item.name === 'Carottes bio'));
  assert.equal(filterShoppingProducts(ranked, 'carrot', 'all')[0].id, 'server');
  assert.equal(filterShoppingProducts(ranked, 'personnel', 'all').length, 1);
});

test('category browsing retains exact server duplicates and usage order without classifying similar names', () => {
  const products = buildShoppingProducts('fr', [{ id: 'carrot', name: 'Carotte' }, { id: 'custom', name: 'Carotte préparation maison' }]);
  const before = structuredClone(products);
  const ranked = rankShoppingProducts(products, [{ name: 'Carotte', count: 4, lastUsed: 1 }], 'fr');
  const produce = filterShoppingProducts(ranked, '', 'produce');
  assert.equal(produce[0].id, 'mealie:carrot');
  assert.equal(produce.filter(product => product.name === 'Carotte').length, 1);
  assert.ok(!produce.some(product => product.id === 'mealie:custom'));
  assert.equal(filterShoppingProducts(ranked, 'carotte', 'mealie').length, 2);
  assert.equal(filterShoppingProducts(ranked, 'carrot', 'produce')[0].id, 'mealie:carrot');
  assert.deepEqual(products, before);
});
