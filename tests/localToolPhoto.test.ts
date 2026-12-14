import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import type * as ToolPhotos from '../src/lib/catalogue/localToolPhoto';

const source = ts.transpileModule(readFileSync('src/lib/catalogue/localToolPhoto.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: false },
}).outputText;
const server = 'https://mealie.example/api/';
const photo = { uri: 'file:///picker/test', extension: 'PNG' };

function fixture() {
  const pointers = new Map<string, string>();
  const files = new Map<string, number>([[photo.uri, 1024]]);
  const folders = new Set<string>();
  let failedCommit = false;
  let notifications = 0;
  const storage = {
    getItem: async (key: string) => pointers.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      if (failedCommit) throw new Error('Simulated storage failure');
      pointers.set(key, value);
    },
    removeItem: async (key: string) => { pointers.delete(key); },
  };
  const disk = {
    documentDirectory: 'file:///user-data/',
    getInfoAsync: async (uri: string) => files.has(uri) ? { exists: true, isDirectory: false, size: files.get(uri) }
      : { exists: folders.has(uri), isDirectory: folders.has(uri), size: 0 },
    makeDirectoryAsync: async (dir: string) => { folders.add(dir); },
    readDirectoryAsync: async (dir: string) => [...files.keys()].filter(file => file.startsWith(dir)).map(file => file.slice(dir.length)),
    copyAsync: async ({ from, to }: { from: string; to: string }) => {
      const size = files.get(from);
      if (!size) throw new Error('Missing fixture source');
      files.set(to, size);
    },
    deleteAsync: async (uri: string) => { files.delete(uri); },
  };
  function start() {
    const dependencies = new Map<string, unknown>(Object.entries({
      '@react-native-async-storage/async-storage': { default: storage },
      'expo-file-system/legacy': disk,
      'expo-modules-core': { uuid: { v4: randomUUID, v5: (input: string) => createHash('sha256').update(input).digest('hex'), namespace: { url: 'test' } } },
      react: {
        useMemo: (read: () => string | undefined) => read(),
        useEffect: (effect: () => void) => effect(),
        useSyncExternalStore: (subscribe: (listener: () => void) => () => void, read: () => string | undefined) => {
          subscribe(() => { notifications++; }); return read();
        },
      },
    }));
    const moduleExports = {};
    vm.runInNewContext(source, { exports: moduleExports, require: (id: string) => {
      assert.ok(dependencies.has(id)); return dependencies.get(id);
    } });
    // SAFETY: the real compiled module populates its own exports during the call above.
    return moduleExports as typeof ToolPhotos;
  }
  return { pointers, files, folders, disk, start, failCommit: () => { failedCommit = true; }, notifications: () => notifications };
}
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

test('local tool photos survive a restart, use relative pointers and never cross accounts, servers or tool IDs', async () => {
  const f = fixture();
  const original = f.start();
  original.useLocalToolPhoto(server, 'user', 'tool');
  await original.saveLocalToolPhoto(server, 'user', 'tool', photo);
  const uri = original.useLocalToolPhoto(server.slice(0, -1), 'user', 'tool');
  assert.ok(uri && f.files.has(uri));
  assert.equal(f.pointers.size, 1);
  assert.match([...f.pointers.values()][0], /^[a-f0-9-]+\.png$/);
  assert.ok(f.notifications() > 0);
  const restarted = f.start();
  for (const [site, user, tool] of [[server, 'user', 'tool'], [server, 'other', 'tool'], [server, 'user', 'other'], ['https://second.example', 'user', 'tool']]) {
    restarted.useLocalToolPhoto(site, user, tool);
  }
  await settle();
  assert.equal(restarted.useLocalToolPhoto(server, 'user', 'tool'), uri);
  assert.equal(restarted.useLocalToolPhoto(server, 'other', 'tool'), undefined);
  assert.equal(restarted.useLocalToolPhoto(server, 'user', 'other'), undefined);
  assert.equal(restarted.useLocalToolPhoto('https://second.example', 'user', 'tool'), undefined);
});

test('concurrent saves serialize and remove obsolete copies, including crash leftovers at next launch', async () => {
  const f = fixture(); const store = f.start();
  await Promise.all([store.saveLocalToolPhoto(server, 'user', 'tool', photo),
    store.saveLocalToolPhoto(server, 'user', 'tool', { ...photo, extension: '.JPG' })]);
  const current = store.useLocalToolPhoto(server, 'user', 'tool');
  assert.ok(current?.endsWith('.jpg'));
  assert.equal(f.files.size, 2);
  const orphan = [...f.folders][0] + randomUUID() + '.png';
  f.files.set(orphan, 987);
  const restarted = f.start();
  restarted.useLocalToolPhoto(server, 'user', 'tool');
  await settle();
  assert.equal(f.files.has(orphan), false);
  assert.equal(restarted.useLocalToolPhoto(server, 'user', 'tool'), current);
  await restarted.saveLocalToolPhoto(server, 'user', 'tool', null);
  assert.equal(restarted.useLocalToolPhoto(server, 'user', 'tool'), undefined);
  assert.equal(f.pointers.size, 0); assert.deepEqual([...f.files.keys()], [photo.uri]);
});

test('invalid input and an unconfirmed replacement preserve the last committed photo', async () => {
  const f = fixture(); const store = f.start();
  await store.saveLocalToolPhoto(server, 'user', 'tool', photo);
  const original = store.useLocalToolPhoto(server, 'user', 'tool');
  for (const invalid of [{ ...photo, extension: '../file.svg' }, { ...photo, uri: 'https://external.example/photo.jpg' }]) {
    await assert.rejects(store.saveLocalToolPhoto(server, 'user', 'tool', invalid));
  }
  for (const size of [0, store.MAX_TOOL_PHOTO_BYTES + 1]) {
    f.files.set(photo.uri, size);
    await assert.rejects(store.saveLocalToolPhoto(server, 'user', 'tool', photo));
  }
  f.files.set(photo.uri, 200);
  f.failCommit();
  await assert.rejects(store.saveLocalToolPhoto(server, 'user', 'tool', photo));
  assert.equal(store.useLocalToolPhoto(server, 'user', 'tool'), original);
  assert.equal(f.files.size, 2);
});
