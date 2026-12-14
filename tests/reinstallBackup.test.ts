import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { backupSlot, createReinstallBackup, readWithRestore, type BackupStore } from '../src/lib/reinstallBackup';

const memory = () => {
  const items = new Map<string, string>();
  const store: BackupStore = {
    get: async name => items.get(name) ?? null,
    set: async (name, value) => { items.set(name, value); },
    remove: async name => { items.delete(name); },
  };
  return { items, store };
};

test('a backup slot is stable, keychain-safe and distinct per key', () => {
  const key = 'mealie_go.nutrition_goals.v1:https%3A%2F%2Fmealie.example:u1';
  assert.equal(backupSlot(key), backupSlot(key));
  assert.match(backupSlot(key), /^[A-Za-z0-9._-]+$/);
  assert.notEqual(backupSlot(key), backupSlot(`${key}2`));
  assert.notEqual(backupSlot('mealie_go.weight_log.v1:a:u1'), backupSlot('mealie_go.nutrition_goals.v1:a:u1'));
});

test('a value larger than one keychain item is split and read back whole', async () => {
  const { items, store } = memory();
  const backup = createReinstallBackup(store, 100);
  const value = JSON.stringify({ entries: Array.from({ length: 40 }, (_, index) => ({ date: `2026-11-${String(index % 28 + 1).padStart(2, '0')}`, kg: 80 + index / 10 })) });
  await backup.write('k', value);
  assert.ok(items.size > 3);
  for (const stored of items.values()) assert.ok(stored.length <= 100);
  assert.equal(await backup.read('k'), value);
});

test('a shorter value leaves no stale part behind, and another key never reads it', async () => {
  const { items, store } = memory();
  const backup = createReinstallBackup(store, 50);
  await backup.write('k', 'x'.repeat(400));
  const before = items.size;
  await backup.write('k', 'short');
  assert.ok(items.size < before);
  assert.equal(await backup.read('k'), 'short');
  assert.equal(await backup.read('other'), null);
});

test('a damaged backup reads as missing instead of a partial value', async () => {
  const { items, store } = memory();
  const backup = createReinstallBackup(store, 20);
  await backup.write('k', 'y'.repeat(100));
  const part = [...items.keys()].find(name => name.endsWith('.1'))!;
  items.delete(part);
  assert.equal(await backup.read('k'), null);
});

test('after a reinstall the device copy is restored from the backup', async () => {
  const device = new Map<string, string>();
  const storage = { getItem: async (key: string) => device.get(key) ?? null, setItem: async (key: string, value: string) => { device.set(key, value); } };
  const { store } = memory();
  const backup = createReinstallBackup(store);
  await backup.write('goals', '{"objective":"loss"}');
  assert.equal(await readWithRestore(storage, backup, 'goals'), '{"objective":"loss"}');
  assert.equal(device.get('goals'), '{"objective":"loss"}');
});

test('data saved before the backup existed is copied into it on first read', async () => {
  const device = new Map([['weights', '{"entries":[]}']]);
  const storage = { getItem: async (key: string) => device.get(key) ?? null, setItem: async (key: string, value: string) => { device.set(key, value); } };
  const { store } = memory();
  const backup = createReinstallBackup(store);
  assert.equal(await readWithRestore(storage, backup, 'weights'), '{"entries":[]}');
  assert.equal(await backup.read('weights'), '{"entries":[]}');
});

test('a backup that cannot be read never blocks the device copy', async () => {
  const storage = { getItem: async () => null, setItem: async () => undefined };
  const failing: BackupStore = { get: async () => { throw new Error('locked'); }, set: async () => undefined, remove: async () => undefined };
  assert.equal(await readWithRestore(storage, createReinstallBackup(failing), 'goals'), null);
});

test('goals and weigh-ins go through the reinstall backup, and Android backs up its folder', () => {
  for (const hook of ['src/hooks/useNutritionGoals.ts', 'src/hooks/useWeightLog.ts']) {
    const source = readFileSync(hook, 'utf8');
    assert.match(source, /readWithRestore\(/);
    assert.match(source, /reinstallBackup\.write\(/);
  }
  const plugin = readFileSync('plugins/withReinstallBackup.js', 'utf8');
  assert.match(plugin, /domain="file" path="reinstall-backup\/"/);
  assert.match(plugin, /exclude domain="sharedpref" path="SecureStore"/);
  const app: { expo: { plugins: unknown[] } } = JSON.parse(readFileSync('app.json', 'utf8'));
  const plugins = app.expo.plugins;
  assert.ok(plugins.includes('./plugins/withReinstallBackup.js'));
  assert.deepEqual(plugins.find(item => Array.isArray(item) && item[0] === 'expo-secure-store'), ['expo-secure-store', { faceIDPermission: false, configureAndroidBackup: false }]);
});
