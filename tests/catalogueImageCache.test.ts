import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalogueImageCache, type CatalogueCacheStorage } from '../src/lib/catalogue/imageCacheCore';

test('images survive offline and concurrent downloads, errors and cache eviction preserve user files', async () => {
  const files = new Map<string, number>();
  const removed: string[] = [];
  let online = true; let downloads = 0; let status = 200;
  const storage: CatalogueCacheStorage = {
    root: 'app/', ensureDirectory: async () => {},
    info: async path => ({ exists: files.has(path), directory: false, size: files.get(path) ?? 0, modified: 1 }),
    files: async path => [...files.keys()].filter(file => file.startsWith(path)).map(file => file.slice(path.length)),
    remove: async path => { removed.push(path); files.delete(path); },
    download: async (_url, path) => { downloads++; if (!online) throw new Error('offline'); files.set(path, 128); return status; },
    signature: async () => 'iVBORw0KGgo=',
    move: async (from, to) => { files.set(to, files.get(from)!); files.delete(from); },
  };
  const cache = createCatalogueImageCache(storage);
  const first = `https://catalogue.example/media/${'a'.repeat(64)}.png`;
  const paths = await Promise.all([cache(first), cache(first)]);
  assert.equal(paths[0], paths[1]); assert.equal(downloads, 1);
  online = false;
  const restarted = createCatalogueImageCache(storage);
  assert.equal(await restarted(first), paths[0]); assert.equal(downloads, 1);
  await assert.rejects(restarted(`https://catalogue.example/media/${'b'.repeat(64)}.png`));
  online = true; status = 500;
  await assert.rejects(restarted(`https://catalogue.example/media/${'c'.repeat(64)}.png`));
  assert.equal(files.size, 1);
  status = 200;
  for (let index = 0; index < 64; index++) files.set(`app/catalogue-v1/${index.toString(16).padStart(64, '0')}.png`, 1024 * 1024);
  files.set('app/user-photo.png', 2_000_000);
  await restarted(`https://catalogue.example/media/${'d'.repeat(64)}.png`);
  const total = [...files].filter(([path]) => path.startsWith('app/catalogue-v1/')).reduce((sum, [, size]) => sum + size, 0);
  assert.ok(total <= 64 * 1024 * 1024);
  assert.equal(files.has('app/user-photo.png'), true);
  assert.ok(removed.every(path => path.startsWith('app/catalogue-v1/')));
});
