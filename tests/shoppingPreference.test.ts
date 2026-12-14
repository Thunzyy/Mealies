import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  chooseShoppingPreference, restoreShoppingPreference, shoppingPreferenceKey,
  ShoppingDefaultEntry, type ShoppingPreferenceStorage,
} from '../src/lib/shoppingPreference';

const rows = [{ id: 'family', name: 'Family groceries' }, { id: 'other', name: 'Other groceries' }];

function memoryStorage() {
  const values = new Map<string, string>();
  const storage: ShoppingPreferenceStorage = {
    getItem: async key => values.get(key) ?? null,
    setItem: async (key, value) => { values.set(key, value); },
  };
  return { values, storage };
}

test('default list scope normalizes origins and slashes, preserving server paths and account isolation', () => {
  assert.equal(shoppingPreferenceKey(' HTTPS://MEALIE.EXAMPLE:443/kitchen/// ', ' alice '),
    shoppingPreferenceKey('https://mealie.example/kitchen', 'alice'));
  assert.notEqual(shoppingPreferenceKey('https://mealie.example/Kitchen', 'alice'),
    shoppingPreferenceKey('https://mealie.example/kitchen', 'alice'));
  assert.notEqual(shoppingPreferenceKey('https://mealie.example', 'alice'),
    shoppingPreferenceKey('https://mealie.example', 'bob'));
  assert.notEqual(shoppingPreferenceKey('https://one.example', 'alice'),
    shoppingPreferenceKey('https://two.example', 'alice'));
  for (const invalid of ['', 'not a url', 'file:///recipes']) assert.equal(shoppingPreferenceKey(invalid, 'alice'), null);
  assert.equal(shoppingPreferenceKey('https://mealie.example', ''), null);
});

test('explicit selection is persisted before opening and subsequent selection becomes the default', async () => {
  const { storage, values } = memoryStorage();
  let saved: (() => void) | undefined;
  const delayed: ShoppingPreferenceStorage = {
    getItem: storage.getItem,
    setItem: (key, value) => new Promise(resolve => { saved = () => { values.set(key, value); resolve(); }; }),
  };
  const opened: string[] = [];
  const choosing = chooseShoppingPreference(delayed, 'scope', rows[0], () => true, list => { opened.push(list.id); });
  assert.equal(opened.length, 0);
  assert.ok(saved); saved(); await choosing;
  assert.equal(opened.join(','), 'family');
  await chooseShoppingPreference(storage, 'scope', rows[1], () => true, list => { opened.push(list.id); });
  assert.equal(values.get('scope'), 'other');
  assert.equal((await restoreShoppingPreference(storage, 'scope', async () => rows, () => true))?.id, 'other');
});

test('failed or stale selection never navigates, and scope changes cannot open another account list', async () => {
  const { storage } = memoryStorage();
  let opened = false;
  await chooseShoppingPreference(storage, 'old-scope', rows[0], () => false, () => { opened = true; });
  assert.equal(opened, false);
  await assert.rejects(chooseShoppingPreference({ ...storage, setItem: async () => { throw new Error('disk unavailable'); } },
    'scope', rows[0], () => true, () => { opened = true; }), /disk unavailable/);
  assert.equal(opened, false);
  assert.equal(await restoreShoppingPreference(storage, 'new-scope', async () => rows, () => true), null);
});

test('missing/inaccessible lists and transient failures leave the chooser and preserve the preference', async () => {
  const { storage, values } = memoryStorage();
  await storage.setItem('scope', 'family');
  const otherLists = [rows[1], { id: 'third', name: 'Third groceries' }];
  assert.equal(await restoreShoppingPreference(storage, 'scope', async () => otherLists, () => true), null);
  assert.equal(await restoreShoppingPreference(storage, 'scope', async () => [], () => true), null);
  assert.equal(await restoreShoppingPreference(storage, 'scope', async () => null, () => true), null);
  assert.equal(await restoreShoppingPreference(storage, 'scope', async () => rows, () => false), null);
  assert.equal(values.get('scope'), 'family');
  assert.equal((await restoreShoppingPreference(storage, 'scope', async () => rows, () => true))?.id, 'family');
});

test('a sole accessible list opens without a saved selection or after a saved list disappears', async () => {
  const { storage, values } = memoryStorage();
  const refresh = async () => [rows[1]];
  assert.equal(await restoreShoppingPreference(storage, 'scope', refresh, () => true), rows[1]);
  assert.equal(values.has('scope'), false);
  await storage.setItem('scope', 'family');
  assert.equal(await restoreShoppingPreference(storage, 'scope', refresh, () => true), rows[1]);
  assert.equal(values.get('scope'), 'family');
  assert.equal(await restoreShoppingPreference(storage, 'scope', refresh, () => false), null);
});

test('a failed local preference read still allows a sole accessible list to open', async () => {
  const { storage } = memoryStorage();
  const unavailableStorage = { ...storage, getItem: async () => { throw new Error('disk unavailable'); } };
  assert.equal(await restoreShoppingPreference(unavailableStorage, 'scope', async () => [rows[1]], () => true), rows[1]);
  assert.equal(await restoreShoppingPreference(unavailableStorage, 'scope', async () => rows, () => true), null);
});

test('late storage and refresh results do not reopen a list after leaving the chooser', async () => {
  const { storage } = memoryStorage();
  await storage.setItem('scope', 'family');
  let resolveRows: ((result: typeof rows) => void) | undefined;
  let active = true;
  const restoring = restoreShoppingPreference(storage, 'scope',
    () => new Promise<typeof rows>(resolve => { resolveRows = resolve; }), () => active);
  active = false;
  assert.ok(resolveRows); resolveRows(rows);
  assert.equal(await restoring, null);
});

test('cold/tab entry opens once, Back and explicit chooser stay visible, tab reentry opens again', () => {
  const entry = new ShoppingDefaultEntry();
  assert.equal(entry.consume(), true);
  assert.equal(entry.consume(), false); // Back from detail.
  entry.enterTab(true);
  assert.equal(entry.consume(), true);
  entry.enterTab(false); // Detail already open when tab is revisited.
  assert.equal(entry.consume(), false); // Back still reaches chooser.
  entry.enterTab(true);
  assert.equal(entry.consume(true), false); // Explicit chooser route.
  assert.equal(entry.consume(), false);
  entry.enterTab(true);
  assert.equal(entry.consume(), true);
});

test('a preloaded Shopping tab opens the default list in the background, without animation', () => {
  const entry = new ShoppingDefaultEntry();
  assert.equal(entry.waiting(), true, 'Before the first visit the default may open while the tab is preloaded');
  assert.equal(entry.consume(), true);
  assert.equal(entry.waiting(), false, 'Once opened, leaving and preloading never reopen it');
  const screen = readFileSync('src/screens/ShoppingListsScreen.tsx', 'utf8');
  assert.match(screen, /if \(!focused && \(chooseList \|\| !defaultEntry\.current\.waiting\(\)\)\) return;/);
  // A push never brings the tab forward, unlike navigate, and opens only over the chooser.
  assert.match(screen, /StackActions\.push\('ShoppingListDetail', \{ listId: list\.id, listName: list\.name, instant: true \}\)/);
  assert.match(screen, /currentScope\.current === preferenceKey && chooserOnTop\(\)/);
  assert.match(readFileSync('src/navigation/RootNavigator.tsx', 'utf8'),
    /options=\{\(\{ route \}\) => \(\{ animation: route\.params\.instant \? 'none' : screenOptions\.animation \}\)\}/);
});
