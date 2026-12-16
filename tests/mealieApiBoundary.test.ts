import test from 'node:test';
import * as cachedReadModule from '../src/lib/cachedRead';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as zod from 'zod';
import * as schemas from '../src/lib/mealieSchemas';
import * as pushActivity from '../src/lib/push/activity';
import * as multipart from '../src/lib/nativeMultipart';
import * as shoppingCollaboration from '../src/lib/shoppingCollaboration';
import * as mealPlanSlots from '../src/lib/mealPlanSlots';
import * as mealPlanChanges from '../src/lib/mealPlanChanges';
import * as recipeReads from '../src/lib/recipeReads';
import * as recipeChanges from '../src/lib/recipeChanges';
import * as householdMembers from '../src/lib/householdMembers';
import * as profileSettings from '../src/lib/profileSettings';
import * as shoppingRecipeIngredients from '../src/lib/shoppingRecipeIngredients';
import type * as Mealie from '../src/lib/mealieApi';
import { mealPlanMovePayload } from '../src/lib/mealPlanPresentation';
import type { MealPlanEntry, ShoppingListItem, ShoppingListItemsCollection, ShoppingListWithItems, UserProfile } from '../src/types';

const source = ts.transpileModule(readFileSync('src/lib/mealieApi.ts', 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
}).outputText;

// Execute the real API boundary with in-memory storage and synthetic replies.
// No native module, production account or HTTP request is used by these tests.
function harness() {
  const secure = new Map<string, string>();
  const storage = new Map<string, string>();
  const replies: Array<Response | Error> = [];
  const replyEffects = new Map<Response, () => void | Promise<void>>();
  const requests: Array<{url: string; options?: RequestInit}> = [];
  const nativeRequests: string[] = [];
  const fetch = async (url: string, options?: RequestInit) => {
    requests.push({url, options});
    const reply = replies.shift();
    assert.ok(reply, 'Each HTTP request requires an explicit synthetic response');
    if (reply instanceof Error) throw reply;
    await replyEffects.get(reply)?.();
    return reply;
  };
  const dependencies = new Map<string, object>(Object.entries({
    zod, './mealieSchemas': schemas, './push/activity': pushActivity, './nativeMultipart': multipart,
    './shoppingCollaboration': shoppingCollaboration,
    './householdMembers': householdMembers,
    './profileSettings': profileSettings,
    './shoppingRecipeIngredients': shoppingRecipeIngredients,
    './mealPlanSlots': mealPlanSlots,
    './mealPlanChanges': mealPlanChanges,
    './recipeReads': recipeReads,
    './recipeChanges': recipeChanges,
    '../i18n': { __esModule: true, default: { t: (key: string) => key } },
    'react-native-url-polyfill/auto': {}, 'expo/fetch': {fetch: async (url: string, options?: RequestInit) => {
      nativeRequests.push(url); return fetch(url, options);
    }},
    './sessionEvents': {notifySessionExpired: () => {}},
    './proxySessionHeaders': {PROXY_HEADERS_KEY: 'proxy', forgetProxyHeaderRecord: () => {}},
    './cachedRead': cachedReadModule,
    './browserTransport': {mealieFetch: fetch, usesBrowserTransport: () => false},
    '@react-native-async-storage/async-storage': {__esModule: true, default: {
      getItem: async (key: string) => storage.get(key) ?? null,
      setItem: async (key: string, value: string) => { storage.set(key, value); },
      removeItem: async (key: string) => { storage.delete(key); },
    }},
    'expo-secure-store': {
      getItemAsync: async (key: string) => secure.get(key) ?? null,
      setItemAsync: async (key: string, value: string) => { secure.set(key, value); },
      deleteItemAsync: async (key: string) => { secure.delete(key); },
    },
  }));
  const exports = {};
  vm.runInNewContext(source, {exports, Headers, URLSearchParams, Error, SyntaxError,
    require: (id: string) => { assert.ok(dependencies.has(id), `Unexpected dependency: ${id}`); return dependencies.get(id); },
  });
  // SAFETY: the real module has populated exports above; tests exercise its
  // public contract, including runtime validation of deliberately invalid data.
  const mealie = exports as typeof Mealie;
  return {mealie, secure, storage, replies, requests, nativeRequests, replyEffects};
}

const originalSession = { serverUrl: 'https://synthetic-shopping.example', token: 'synthetic-original-token' };

test('ingredient count uses the server catalog total with a single-row page and the current session', async () => {
  const h = harness();
  await h.mealie.saveServerUrl(originalSession.serverUrl); await h.mealie.saveToken(originalSession.token);
  const scope = { ...originalSession, isCurrent: () => true };
  for (const total of [87, 0]) {
    h.replies.push(Response.json({ total, items: total ? [{ id: 'one' }] : [] }));
    assert.equal(await h.mealie.api.getFoodCount(scope), total);
  }
  assert.ok(h.requests.every(r => r.url === originalSession.serverUrl + '/api/foods?perPage=1'));
  await assert.rejects(() => h.mealie.api.getFoodCount({ ...scope, isCurrent: () => false }));
  assert.equal(h.requests.length, 2);
});

test('classification creation uses the organizer POST endpoints and validates their returned identities', async () => {
  const h = harness();
  await h.mealie.saveServerUrl(originalSession.serverUrl); await h.mealie.saveToken(originalSession.token);
  for (const kind of ['tags', 'categories'] as const) {
    const value = { id: 'synthetic-organizer', name: 'Weekend', slug: 'weekend' };
    h.replies.push(new Response(JSON.stringify(value), { status: 201, headers: { 'content-type': 'application/json' } }));
    const result = await (kind === 'tags' ? h.mealie.api.createTag({ name: 'Weekend' }) : h.mealie.api.createCategory({ name: 'Weekend' }));
    assert.deepEqual(result, value);
    const request = h.requests.at(-1)!;
    assert.equal(request.url, `${originalSession.serverUrl}/api/organizers/${kind}`);
    assert.equal(request.options?.method, 'POST'); assert.equal(request.options?.body, '{"name":"Weekend"}');
  }
});

test('API token kind survives a restart and explicit logout clears it with the token', async () => {
  const h = harness();
  assert.equal(await h.mealie.getAuthTokenKind(), 'session', 'Legacy sessions retain their existing behavior');
  await h.mealie.saveToken('synthetic-personal-api-token');
  await h.mealie.saveAuthTokenKind('api-token');
  assert.equal(await h.mealie.getAuthTokenKind(), 'api-token');
  assert.equal(await h.mealie.getToken(), 'synthetic-personal-api-token');
  assert.equal(h.storage.size, 0, 'Token and kind stay in secure storage');
  await h.mealie.clearCredentials();
  assert.equal(await h.mealie.getToken(), '');
  assert.equal(await h.mealie.getAuthTokenKind(), 'session');
});

test('API-token validation uses native HTTPS with proxy headers and refuses redirects independently of browser transport', async () => {
  const h = harness();
  h.replies.push(new Response(JSON.stringify({ id: 'synthetic-user', group: 'group', groupSlug: 'group', household: 'household' }),
    { headers: { 'content-type': 'application/json' } }));
  await h.mealie.validateSession('https://synthetic.example', 'synthetic-api-token', [
    { name: 'CF-Access-Client-Id', value: 'synthetic-client-id' },
    { name: 'CF-Access-Client-Secret', value: 'synthetic-client-secret' },
  ], 'native');
  assert.equal(h.nativeRequests.length, 1);
  assert.equal(h.requests[0].options?.redirect, 'error');
  const headers = new Headers(h.requests[0].options?.headers);
  assert.equal(headers.get('Authorization'), 'Bearer synthetic-api-token');
  assert.equal(headers.get('CF-Access-Client-Id'), 'synthetic-client-id');
  assert.equal(headers.get('CF-Access-Client-Secret'), 'synthetic-client-secret');
});

test('proxy headers accompany password login without persisting candidate credentials', async () => {
  const h = harness();
  h.replies.push(new Response('{"access_token":"synthetic-session-token"}', {
    headers: { 'content-type': 'application/json' },
  }));
  const result = await h.mealie.login('https://synthetic.example/', 'synthetic-user', 'synthetic-password', [
    { name: ' CF-Access-Client-Id ', value: ' synthetic-client-id ' },
    { name: 'CF-Access-Client-Secret', value: ' synthetic-client-secret ' },
  ]);
  assert.equal(result.token, 'synthetic-session-token');
  assert.equal(h.requests[0].url, 'https://synthetic.example/api/auth/token');
  const headers = new Headers(h.requests[0].options?.headers);
  assert.equal(headers.get('CF-Access-Client-Id'), 'synthetic-client-id');
  assert.equal(headers.get('CF-Access-Client-Secret'), 'synthetic-client-secret');
  assert.equal(headers.get('Content-Type'), 'application/x-www-form-urlencoded');
  assert.equal(h.secure.size, 0, 'Only committed sign-in may persist credentials');
});

test('authenticated reads retain the API token and saved proxy headers, including after a storage reload', async () => {
  const h = harness();
  await h.mealie.saveServerUrl('https://synthetic.example');
  await h.mealie.saveToken('synthetic-personal-token');
  await h.mealie.saveAuthTokenKind('api-token');
  await h.mealie.saveProxyHeaders([
    { name: 'CF-Access-Client-Id', value: 'synthetic-client-id' },
    { name: 'CF-Access-Client-Secret', value: 'synthetic-client-secret' },
  ]);
  const restored = harness();
  for (const [key, value] of h.secure) restored.secure.set(key, value);
  for (const [key, value] of h.storage) restored.storage.set(key, value);
  for (const session of [h, restored]) {
    session.replies.push(new Response(JSON.stringify({ id: 'synthetic-user', group: 'group', groupSlug: 'group', household: 'household' }), {
      headers: { 'content-type': 'application/json' },
    }));
    const profile = await session.mealie.api.getSelf();
    assert.equal(profile.id, 'synthetic-user');
    const headers = new Headers(session.requests[0].options?.headers);
    assert.equal(headers.get('Authorization'), 'Bearer synthetic-personal-token');
    assert.equal(headers.get('CF-Access-Client-Id'), 'synthetic-client-id');
    assert.equal(headers.get('CF-Access-Client-Secret'), 'synthetic-client-secret');
    assert.equal(await session.mealie.getAuthTokenKind(), 'api-token');
    assert.ok(![...session.storage.values()].some(value => value.includes('synthetic-client-secret')));
  }
});

test('rejected API tokens and proxy challenges preserve the active credentials', async () => {
  const h = harness();
  await h.mealie.saveToken('synthetic-existing-token');
  await h.mealie.saveProxyHeaders([{ name: 'X-Access', value: 'synthetic-existing-proxy' }]);
  const before = [...h.secure];
  for (const reply of [
    new Response('{"detail":"Unauthorized"}', { status: 401, headers: { 'content-type': 'application/json' } }),
    new Response('Denied by proxy', { status: 403 }),
    new Response('<html>Access login</html>', { headers: { 'content-type': 'text/html' } }),
  ]) {
    h.replies.push(reply);
    await assert.rejects(h.mealie.validateSession('https://synthetic.example', 'synthetic-candidate-token', [], 'native'));
    assert.deepEqual([...h.secure], before);
  }
  assert.equal(h.nativeRequests.length, 3);
});

async function scopedHarness() {
  const h = harness();
  await h.mealie.saveServerUrl(originalSession.serverUrl);
  await h.mealie.saveToken(originalSession.token);
  return h;
}

test('editing only personal fields preserves live permissions, provider and announcement cursor without sending tokens', async () => {
  const h = await scopedHarness();
  const scope = { ...originalSession, isCurrent: () => true };
  const live = { id: 'account', username: 'reader', fullName: 'Reader', email: 'reader@example.org',
    authMethod: 'OIDC', admin: false, group: 'Group', groupSlug: 'group', household: 'Home',
    canManage: false, canInvite: true, canOrganize: false, canManageHousehold: true, advanced: true,
    showAnnouncements: false, lastReadAnnouncement: 'previous', tokens: [{ id: 2, name: 'phone' }] };
  h.replies.push(Response.json(live), Response.json({ message: 'Updated' }));
  await h.mealie.api.updateSelf(live.id, { fullName: 'Updated' }, scope);
  assert.deepEqual(h.requests.map(r => [new URL(r.url).pathname, r.options?.method ?? 'GET']), [['/api/users/self', 'GET'], ['/api/users/account', 'PUT']]);
  const { groupSlug: _slug, tokens: _tokens, ...expected } = live;
  assert.deepEqual(JSON.parse(String(h.requests[1].options?.body)), { ...expected, fullName: 'Updated' });
  h.replies.push(Response.json({ ...live, id: 'different' }));
  await assert.rejects(h.mealie.api.updateSelf(live.id, { advanced: false }, scope));
  assert.equal(h.requests.length, 3);
});

test('single-use invitations, email delivery and personal token lifecycle follow Mealie endpoints', async () => {
  const h = await scopedHarness();
  const scope = { ...originalSession, isCurrent: () => true };
  const target = { groupId: 'test-group', householdId: 'test-household' };
  const priorStorage = [...h.storage.entries()];
  h.replies.push(Response.json({ token: 'test-link' }), Response.json({ success: false }),
    Response.json({ token: 'test-access' }, { status: 201 }), Response.json({ message: 'removed' }));
  const invite = await h.mealie.api.createInvitation(target, scope);
  assert.deepEqual(JSON.parse(String(h.requests[0].options?.body)), { ...target, uses: 1 });
  assert.equal((await h.mealie.api.emailInvitation('fixture@example.org', invite.token, scope)).success, false);
  assert.equal((await h.mealie.api.createProfileToken('test', scope)).token, 'test-access');
  await h.mealie.api.revokeProfileToken(4, scope);
  assert.deepEqual(h.requests.map(r => new URL(r.url).pathname), ['/api/households/invitations', '/api/households/invitations/email', '/api/users/api-tokens', '/api/users/api-tokens/4']);
  assert.equal(h.requests.at(-1)?.options?.method, 'DELETE');
  assert.deepEqual([...h.storage.entries()], priorStorage);
  assert.equal(await h.mealie.getToken(), originalSession.token);
});

test('profile photo uses the profile multipart field and password changes cannot cross sessions', async () => {
  const h = await scopedHarness();
  let current = true;
  const scope = { ...originalSession, isCurrent: () => current };
  const file = { uri: 'file:///synthetic/avatar.png', name: 'avatar.png', type: 'image/png' };
  h.replies.push(new Response('null'), Response.json({ message: 'updated' }));
  await h.mealie.api.updateProfileImage('user-id', file, scope);
  const upload = h.requests[0];
  assert.equal(new URL(upload.url).pathname, '/api/users/user-id/image');
  assert.equal(upload.options?.method, 'POST');
  const body = upload.options?.body;
  assert.ok(body instanceof multipart.NativeMultipart);
  assert.deepEqual(body.parts, [{ name: 'profile', file }]);
  await h.mealie.api.changeMyPassword('old-fixture', 'new-fixture', scope);
  assert.equal(h.requests[1].options?.method, 'PUT');
  assert.equal(new URL(h.requests[1].url).pathname, '/api/users/password');
  assert.deepEqual(JSON.parse(String(h.requests[1].options?.body)), { currentPassword: 'old-fixture', newPassword: 'new-fixture' });
  current = false;
  await assert.rejects(h.mealie.api.changeMyPassword('old-fixture', 'new-fixture', scope));
  await assert.rejects(h.mealie.api.updateProfileImage('user-id', file, scope));
  assert.equal(h.requests.length, 2);
});

function shoppingReply(listItems: ShoppingListItem[]): Response {
  return new Response(JSON.stringify({
    id: 'synthetic-list', name: 'Synthetic groceries', groupId: 'synthetic-group',
    householdId: 'synthetic-household', listItems,
  }), { headers: { 'content-type': 'application/json' } });
}

const scopeFailures: Array<'server' | 'token' | 'unmounted'> = ['server', 'token', 'unmounted'];
for (const failure of scopeFailures) {
  test(`shopping POST and PUT dispatch no HTTP when the captured ${failure} scope is stale`, async () => {
    const operations: Array<(api: typeof Mealie.api, scope: Mealie.ShoppingRequestScope) => Promise<ShoppingListItemsCollection | ShoppingListWithItems>> = [
      (api, scope) => api.addShoppingItem('synthetic-list', 'Rice', 1, undefined, scope),
      (api, scope) => api.updateShoppingItem('synthetic-item', { checked: true }, scope),
      (api, scope) => api.addRecipesToShoppingList('synthetic-list', ['synthetic-recipe'], 1, undefined, scope),
    ];
    for (const operation of operations) {
      const h = await scopedHarness();
      const scope: Mealie.ShoppingRequestScope = { ...originalSession, isCurrent: () => failure !== 'unmounted' };
      if (failure === 'server') await h.mealie.saveServerUrl('https://synthetic-other-server.example');
      if (failure === 'token') await h.mealie.saveToken('synthetic-other-account-token');
      await assert.rejects(operation(h.mealie.api, scope), /Session changed/);
      assert.equal(h.requests.length, 0, 'The scope check must precede dispatch, including mutation dispatch');
    }
  });
}

test('a current shopping scope permits each explicit POST/PUT exactly once', async () => {
  const h = await scopedHarness();
  const scope: Mealie.ShoppingRequestScope = { ...originalSession, isCurrent: () => true };
  const item = { id: 'synthetic-item', shoppingListId: 'synthetic-list', checked: false, position: 0 };
  for (const checked of [false, true]) h.replies.push(new Response(JSON.stringify({
    createdItems: [], updatedItems: [{ ...item, checked }], deletedItems: [],
  }), { headers: { 'content-type': 'application/json' } }));
  await h.mealie.api.addShoppingItem('synthetic-list', 'Rice', 1, undefined, scope);
  await h.mealie.api.updateShoppingItem(item.id, { checked: true }, scope);
  assert.deepEqual(h.requests.map(request => request.options?.method), ['POST', 'PUT']);
  assert.ok(h.requests.every(request => request.url.startsWith(originalSession.serverUrl + '/api/')));
});

test('shopping creation explicitly sends zero for an omitted quantity instead of accepting the server default of one', async () => {
  const h = await scopedHarness();
  for (const quantity of [undefined, 0, 1.5]) {
    h.replies.push(new Response(JSON.stringify({ createdItems: [], updatedItems: [], deletedItems: [] }),
      { headers: { 'content-type': 'application/json' } }));
    await h.mealie.api.addShoppingItem('synthetic-list', 'Rice', quantity);
    const request = h.requests.at(-1)!;
    assert.equal(request.options?.method, 'POST');
    assert.deepEqual(JSON.parse(String(request.options?.body)), {
      shoppingListId: 'synthetic-list', note: 'Rice', isFood: false, checked: false, quantity: quantity ?? 0,
    });
  }
  assert.equal(h.requests.length, 3);
});

test('clearing a shopping quantity keeps zero and requests fresh display text in the PUT body', async () => {
  const h = await scopedHarness();
  const item: ShoppingListItem = {
    id: 'synthetic-item', shoppingListId: 'synthetic-list', checked: false, position: 4,
    note: 'Rice', quantity: 0, display: '', unitId: 'synthetic-unit', extras: { foreign: 'preserved' },
    recipeReferences: [{ id: 'synthetic-ref', shoppingListItemId: 'synthetic-item', recipeId: 'synthetic-recipe', recipeQuantity: 2 }],
  };
  h.replies.push(new Response(JSON.stringify({ createdItems: [], updatedItems: [item], deletedItems: [] }),
    { headers: { 'content-type': 'application/json' } }));
  await h.mealie.api.updateShoppingItem(item.id, item);
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].options?.method, 'PUT');
  assert.deepEqual(JSON.parse(String(h.requests[0].options?.body)), item);
});

test('an account switch after the recipe pre-read refuses its POST before any ingredients are added', async () => {
  const h = await scopedHarness();
  const scope: Mealie.ShoppingRequestScope = { ...originalSession, isCurrent: () => true };
  const before = shoppingReply([]);
  h.replies.push(before);
  h.replyEffects.set(before, () => h.mealie.saveToken('synthetic-other-account-token'));
  await assert.rejects(h.mealie.api.addRecipesToShoppingList('synthetic-list', ['synthetic-recipe'], 1,
    { id: 'synthetic-author', name: 'Synthetic author' }, scope), /Session changed/);
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].options?.method ?? 'GET', 'GET');
  assert.match(h.requests[0].url, /\/shopping\/lists\/synthetic-list$/);
});

function recipeReply(id: string): Response {
  return new Response(JSON.stringify({ id, name: id, slug: id, userId: 'user', groupId: 'group',
    recipeIngredient: [{ quantity: 200, food: { id: 'rice', name: 'Riz' }, unit: { name: 'g' } }],
  }), { headers: { 'content-type': 'application/json' } });
}

test('quantity-free bulk import loads each distinct recipe once and sends one complete POST with every planned occurrence', async () => {
  const h = await scopedHarness();
  const scope: Mealie.ShoppingRequestScope = { ...originalSession, isCurrent: () => true };
  h.replies.push(recipeReply('rice'), recipeReply('soup'), shoppingReply([]));
  await h.mealie.api.addRecipesToShoppingList('synthetic-list', ['rice', 'soup', 'rice'], 1, undefined, scope, undefined, true);
  assert.deepEqual(h.requests.map(r => r.options?.method ?? 'GET'), ['GET', 'GET', 'POST']);
  const payload = JSON.parse(String(h.requests[2].options?.body));
  assert.deepEqual(payload.map((p: { recipeId: string }) => p.recipeId), ['rice', 'soup', 'rice']);
  for (const entry of payload) {
    assert.equal(entry.recipeIncrementQuantity, 1);
    assert.equal(entry.recipeIngredients[0].quantity, 0);
    assert.equal(entry.recipeIngredients[0].unit, undefined);
    assert.equal(entry.recipeIngredients[0].food.id, 'rice');
  }
});

test('quantity-free preflight cannot write a partial batch or dispatch after account change', async () => {
  for (const failure of ['missing-recipe', 'changed-account']) {
    const h = await scopedHarness();
    const scope: Mealie.ShoppingRequestScope = { ...originalSession, isCurrent: () => true };
    if (failure === 'missing-recipe') {
      h.replies.push(recipeReply('rice'), new Response('missing', { status: 404 }));
    } else {
      const recipe = recipeReply('rice'); h.replies.push(recipe);
      h.replyEffects.set(recipe, () => h.mealie.saveToken('synthetic-next-account'));
    }
    const recipeIds = failure === 'missing-recipe' ? ['rice', 'missing'] : ['rice'];
    await assert.rejects(h.mealie.api.addRecipesToShoppingList('synthetic-list', recipeIds, 1, undefined, scope, undefined, true));
    assert.equal(h.requests.length, recipeIds.length);
    assert.ok(h.requests.every(r => !r.options?.method || r.options.method === 'GET'));
  }
});

test('an account switch after successful recipe creation refuses metadata PUT and reports applied creation', async () => {
  const h = await scopedHarness();
  const scope: Mealie.ShoppingRequestScope = { ...originalSession, isCurrent: () => true };
  const added: ShoppingListItem = {
    id: 'synthetic-item', shoppingListId: 'synthetic-list', checked: false, position: 0,
    note: 'Rice', quantity: 1, extras: { foreign: 'preserved' },
    recipeReferences: [{ id: 'synthetic-reference', shoppingListItemId: 'synthetic-item',
      recipeId: 'synthetic-recipe', recipeQuantity: 1, recipeScale: 1 }],
  };
  const before = shoppingReply([]);
  const created = shoppingReply([added]);
  const freshForMetadata = shoppingReply([added]);
  h.replies.push(before, created, freshForMetadata);
  // The POST and the attribution pre-read succeed under the original account.
  // Switching after that read isolates the final metadata write's own guard.
  h.replyEffects.set(freshForMetadata, () => h.mealie.saveToken('synthetic-other-account-token'));
  await assert.rejects(h.mealie.api.addRecipesToShoppingList('synthetic-list', ['synthetic-recipe'], 1,
    { id: 'synthetic-author', name: 'Synthetic author' }, scope), error => {
    assert.ok(error instanceof shoppingCollaboration.ShoppingAttributionError);
    assert.equal(error.creationApplied, true);
    assert.equal(error.completedCount, 0);
    return true;
  });
  assert.deepEqual(h.requests.map(request => request.options?.method ?? 'GET'), ['GET', 'POST', 'GET']);
  assert.equal(h.replies.length, 0, 'Every successful read/write has an explicit acknowledged reply');
});

test('invalid saved account data is rejected before legacy credentials are migrated', async () => {
  const h = harness();
  h.storage.set(h.mealie.SAVED_ACCOUNTS_KEY, '[{"password":123}]');
  await assert.rejects(h.mealie.getSavedAccounts(), /format inattendu/);
  assert.equal(h.secure.has(h.mealie.SAVED_ACCOUNTS_KEY), false);
  assert.equal(h.storage.has(h.mealie.SAVED_ACCOUNTS_KEY), true, 'Invalid source is preserved for recovery');
  h.secure.set('proxy', '[{"name":"X-Access","value":false}]');
  await assert.rejects(h.mealie.getProxyHeaders(), /format inattendu/);
});

test('login rejects malformed tokens and keeps protected-HTML errors distinct from credentials', async () => {
  const h = harness();
  h.replies.push(new Response('{"access_token":42}', {headers: {'content-type': 'application/json'}}));
  await assert.rejects(h.mealie.login('https://example.test', 'test', 'synthetic'), /format inattendu/);
  h.replies.push(new Response('<html>Access</html>', {headers: {'content-type': 'text/html'}}));
  await assert.rejects(h.mealie.login('https://example.test', 'test', 'synthetic'), /Utilisez le bouton Connexion/);
  h.replies.push(new Response('{"detail":"Account locked"}', {status: 423, headers: {'content-type': 'application/json'}}));
  await assert.rejects(h.mealie.login('https://example.test', 'test', 'synthetic'), /Account locked/);
});

test('typed reads cannot pretend an empty 204 is a recipe, while successful void operations accept it', async () => {
  const h = harness();
  h.replies.push(new Response(null, {status: 204}));
  await assert.rejects(h.mealie.api.getRecipe('synthetic'), /JSON invalide/);
  h.replies.push(new Response(null, {status: 204}));
  await h.mealie.api.deleteRecipe('synthetic');
  assert.equal(h.requests.length, 2);
});

test('void mutations reject an HTTP 200 proxy challenge while accepting unused valid JSON', async () => {
  const h = harness();
  h.replies.push(new Response('<html>Cloudflare Access login</html>', {status: 200, headers: {'content-type': 'text/html'}}));
  await assert.rejects(h.mealie.api.deleteRecipe('synthetic'), /JSON invalide/);
  assert.equal(h.requests.length, 1, 'A rejected success response must never cause an automatic mutation retry');
  h.replies.push(new Response('{"id":"synthetic"}', {status: 200, headers: {'content-type': 'application/json'}}));
  await h.mealie.api.deleteRecipe('synthetic');
  h.replies.push(new Response('null', {status: 200, headers: {'content-type': 'application/json'}}));
  await h.mealie.api.removeFavorite('synthetic-user', 'synthetic');
  assert.equal(h.requests.length, 3);
});

test('shopping updates expose the server-created/updated/deleted collection without casting a single item', async () => {
  const h = harness();
  h.replies.push(new Response(JSON.stringify({createdItems: [], updatedItems: [
    {id: 'item', shoppingListId: 'list', checked: true, position: 0},
  ], deletedItems: []}), {headers: {'content-type': 'application/json'}}));
  const changes = await h.mealie.api.updateShoppingItem('item', {checked: true});
  assert.equal(changes.updatedItems[0].checked, true);
  assert.deepEqual(changes.deletedItems, []);
});

test('meal reassignment uses the update route and preserves the server entry identity and authored content', async () => {
  const h = harness();
  const original: MealPlanEntry = { id: 41, groupId: 'group', householdId: 'household', userId: 'user',
    date: '2026-10-19', entryType: 'dessert', title: 'Cake', text: 'Keep chilled.\nServe at lunch.', recipeId: 'cake' };
  const updated = { ...original, entryType: 'lunch' };
  h.replies.push(new Response(JSON.stringify({ page: 1, per_page: -1, total: 1, total_pages: 1, items: [original] }), { headers: { 'content-type': 'application/json' } }));
  h.replies.push(new Response(JSON.stringify(updated), { headers: { 'content-type': 'application/json' } }));
  const result = await h.mealie.api.updateMealPlan(original.id, mealPlanMovePayload(original, 'lunch'));
  assert.equal(h.requests.length, 2);
  assert.ok(h.requests[1].url.endsWith('/api/households/mealplans/41'));
  assert.equal(h.requests[1].options?.method, 'PUT');
  assert.equal(h.requests[1].options?.body, JSON.stringify(updated));
  assert.equal(result.id, original.id);
  assert.equal(result.entryType, 'lunch');
  assert.equal(result.text, original.text);
});

test('replacing a planned recipe preserves its latest metadata and other entries in the same meal', async () => {
  const h = harness();
  await h.mealie.saveServerUrl(originalSession.serverUrl); await h.mealie.saveToken(originalSession.token);
  const scope = { ...originalSession, isCurrent: () => true };
  const original: MealPlanEntry = { id: 42, groupId: 'g', householdId: 'h', userId: 'u', date: '2026-10-19', entryType: 'snack', recipeId: 'one' };
  const latest = { ...original, text: 'Keep the note', title: 'Afternoon', extension: 'preserved' };
  const revision = mealPlanChanges.getMealPlanRevision();
  h.replies.push(Response.json({ page: 1, per_page: -1, total: 2, total_pages: 1,
    items: [{ ...latest, id: 41 }, { ...latest, recipe: { id: 'one', slug: 'one', name: 'One', groupId: 'g', userId: 'u' } }] }));
  h.replies.push(Response.json({ ...latest, recipeId: 'two' }));
  await h.mealie.api.replaceMealPlanRecipe(original, 'two', scope);
  assert.deepEqual(h.requests.map(req => req.options?.method ?? 'GET'), ['GET', 'PUT']);
  assert.ok(h.requests[1].url.endsWith('/api/households/mealplans/42'));
  assert.deepEqual(JSON.parse(String(h.requests[1].options?.body)), { ...latest, recipeId: 'two' });
  assert.equal(mealPlanChanges.getMealPlanRevision(), revision + 1);
});

test('a standalone note can become a new note or a recipe without a second plan entry', async () => {
  const h = harness();
  await h.mealie.saveServerUrl(originalSession.serverUrl); await h.mealie.saveToken(originalSession.token);
  const scope = { ...originalSession, isCurrent: () => true };
  const entry: MealPlanEntry = { id: 8, groupId: 'g', householdId: 'h', userId: 'u', date: '2026-10-19', entryType: 'snack', title: 'Fruit', text: 'Pear' };
  const page = (item: MealPlanEntry) => Response.json({ page: 1, per_page: -1, total: 1, total_pages: 1, items: [item] });
  for (const change of [{ title: 'Toast' }, { recipeId: 'pasta' }]) {
    const expected = { ...entry, title: '', text: '', ...change };
    h.replies.push(page(entry), Response.json(expected));
    await h.mealie.api.replaceMealPlanContent(entry, change, scope);
    const write = h.requests.at(-1)!;
    assert.equal(write.options?.method, 'PUT');
    assert.ok(write.url.endsWith('/api/households/mealplans/8'));
    assert.deepEqual(JSON.parse(String(write.options.body)), expected);
  }
  for (const changes of [{ title: 'Edited' }, { text: 'Edited' }, { recipeId: 'other' }]) {
    h.replies.push(page({ ...entry, ...changes }));
    await assert.rejects(h.mealie.api.replaceMealPlanContent(entry, { title: 'New' }, scope), /planChanged/);
  }
  assert.equal(h.requests.filter(req => req.options?.method === 'PUT').length, 2);
});

test('replacement refuses a deleted, moved or changed target and a session change after reading', async () => {
  const h = harness();
  await h.mealie.saveServerUrl(originalSession.serverUrl); await h.mealie.saveToken(originalSession.token);
  let current = true;
  const scope = { ...originalSession, isCurrent: () => current };
  const original: MealPlanEntry = { id: 42, groupId: 'g', householdId: 'h', userId: 'u', date: '2026-10-19', entryType: 'lunch', recipeId: 'one' };
  const revision = mealPlanChanges.getMealPlanRevision();
  for (const changes of [null, { recipeId: 'other' }, { date: '2026-10-20' }, { entryType: 'dinner' }, { householdId: 'other' }]) {
    h.replies.push(Response.json({ page: 1, per_page: -1, total: 1, total_pages: 1, items: changes ? [{ ...original, ...changes }] : [] }));
    await assert.rejects(h.mealie.api.replaceMealPlanRecipe(original, 'two', scope), /planChanged/);
  }
  const reply = Response.json({ page: 1, per_page: -1, total: 1, total_pages: 1, items: [original] });
  h.replies.push(reply); h.replyEffects.set(reply, () => { current = false; });
  await assert.rejects(h.mealie.api.replaceMealPlanRecipe(original, 'two', scope), /Session changed/);
  assert.ok(h.requests.every(req => !req.options?.method));
  assert.equal(mealPlanChanges.getMealPlanRevision(), revision);
});

test('meal reassignment keeps HTTP and malformed-response failures visible without automatic writes', async () => {
  const h = harness();
  const original: MealPlanEntry = { id: 42, groupId: 'group', householdId: 'household', userId: 'user',
    date: '2026-10-19', entryType: 'drink', title: 'Infusion' };
  const payload = mealPlanMovePayload(original, 'breakfast');
  h.replies.push(new Response('{"detail":"Synthetic update failure"}', { status: 500 }));
  await assert.rejects(h.mealie.api.updateMealPlan(original.id, payload), /500/);
  h.replies.push(new Response(JSON.stringify({ ...original, entryType: 'unknown' })));
  await assert.rejects(h.mealie.api.updateMealPlan(original.id, payload), /format inattendu/);
  assert.equal(h.requests.length, 2, 'Each failure corresponds to exactly one explicitly requested mutation');
});

test('only a personal rating 404 means the current user has not voted yet', async () => {
  const h = harness();
  h.replies.push(new Response(JSON.stringify({detail: {message: 'User has not rated this recipe', error: true}}), {status: 404}));
  const rating = await h.mealie.api.getMyRating('synthetic-recipe');
  assert.equal(rating.recipeId, 'synthetic-recipe');
  assert.equal(rating.rating, null);
  assert.equal(rating.isFavorite, false);
  h.replies.push(new Response('{"detail":"Not found"}', {status: 404}));
  await assert.rejects(h.mealie.api.getRecipe('synthetic-recipe'), /404/);
});

test('personal rating reads keep auth, server and malformed-response errors visible', async () => {
  const h = harness();
  for (const status of [401, 403, 500]) {
    h.replies.push(new Response('{"detail":"Synthetic failure"}', {status}));
    await assert.rejects(h.mealie.api.getMyRating('synthetic-recipe'), status === 401 ? /UNAUTHORIZED/ : new RegExp(String(status)));
  }
  h.replies.push(new Response('<html>Cloudflare</html>'));
  await assert.rejects(h.mealie.api.getMyRating('synthetic-recipe'), /JSON invalide/);
  h.replies.push(new Response('{"recipeId":"synthetic-recipe","rating":"invalid"}'));
  await assert.rejects(h.mealie.api.getMyRating('synthetic-recipe'), /format inattendu/);
  assert.equal(h.requests.length, 5, 'Read failures never cause automatic retries');
});

const householdAdmin: UserProfile = {
  id: 'synthetic-admin', username: 'synthetic-admin', fullName: 'Synthetic administrator',
  email: 'admin@synthetic.example', admin: true,
  group: 'Current group name', groupSlug: 'current-group', household: 'Current household name',
  groupId: '11111111-1111-4111-8111-111111111111',
  householdId: '22222222-2222-4222-8222-222222222222',
};
const newHouseholdMember: householdMembers.HouseholdMemberInput = {
  fullName: 'Synthetic parent', username: 'synthetic-parent', email: 'parent@synthetic.example',
  password: 'synthetic-password-canary',
};
const createdHouseholdMember = {
  ...newHouseholdMember, id: '33333333-3333-4333-8333-333333333333',
  group: householdAdmin.group, groupSlug: householdAdmin.groupSlug,
  household: householdAdmin.household, groupId: householdAdmin.groupId, householdId: householdAdmin.householdId,
  admin: false, canInvite: false, canManage: false, canManageHousehold: false, canOrganize: false,
};
const memberScope = (): Mealie.ShoppingRequestScope => ({ ...originalSession, isCurrent: () => true });
type SyntheticResponseBody = UserProfile
  | { detail: string | { input: householdMembers.HouseholdMemberInput } }
  | { page: number; per_page: number; total: number; total_pages: number; items: object[] };
const jsonReply = (value: SyntheticResponseBody, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { 'content-type': 'application/json' },
});
const householdPage = (items: object[]) => jsonReply({
  page: 1, per_page: -1, total: items.length, total_pages: 1, items,
});
function memberError(code: householdMembers.HouseholdMemberErrorCode) {
  return (error: Error) => {
    assert.ok(error instanceof householdMembers.HouseholdMemberError);
    assert.equal(error.code, code);
    assert.equal(String(error).includes(newHouseholdMember.password), false, 'Passwords must not escape in visible errors');
    assert.equal(JSON.stringify(error).includes(newHouseholdMember.password), false, 'Passwords must not escape in error metadata');
    return true;
  };
}

test('household creation validates every required field and rejects injected permissions without any HTTP', async () => {
  for (const patch of [
    { fullName: '   ' }, { username: '' }, { email: 'invalid-address' }, { password: 'short' }, { admin: true },
  ]) {
    const h = await scopedHarness();
    await assert.rejects(h.mealie.api.createHouseholdMember({ ...newHouseholdMember, ...patch }, memberScope(), householdAdmin), memberError('invalid'));
    assert.equal(h.requests.length, 0, 'Local validation must run before reads as well as writes');
  }
});

test('ordinary accounts and a revoked administrator cannot dispatch household creation', async () => {
  const ordinary = await scopedHarness();
  await assert.rejects(ordinary.mealie.api.createHouseholdMember(newHouseholdMember, memberScope(), {
    ...householdAdmin, admin: false,
  }), memberError('forbidden'));
  assert.equal(ordinary.requests.length, 0);

  const revoked = await scopedHarness();
  revoked.replies.push(jsonReply({ ...householdAdmin, admin: false }));
  await assert.rejects(revoked.mealie.api.createHouseholdMember(newHouseholdMember, memberScope(), householdAdmin), memberError('forbidden'));
  assert.deepEqual(revoked.requests.map(request => request.options?.method ?? 'GET'), ['GET']);
  assert.match(revoked.requests[0].url, /\/api\/users\/self$/);
});

test('a changed account or household and invalid server scope IDs stop creation before the member read', async () => {
  for (const patch of [
    { id: 'synthetic-other-admin' }, { group: 'Other group' }, { household: 'Other household' },
    { groupId: '44444444-4444-4444-8444-444444444444' },
    { householdId: '44444444-4444-4444-8444-444444444444' },
    { groupId: undefined }, { householdId: 'not-a-uuid' },
  ]) {
    const h = await scopedHarness();
    h.replies.push(jsonReply({ ...householdAdmin, ...patch }));
    await assert.rejects(h.mealie.api.createHouseholdMember(newHouseholdMember, memberScope(), householdAdmin), memberError('scope'));
    assert.equal(h.requests.length, 1);
    assert.ok(h.requests.every(request => !request.options?.method || request.options.method === 'GET'));
  }
});

test('household username and email duplicates are detected case-insensitively before any POST', async () => {
  for (const existing of [
    { id: 'existing', username: newHouseholdMember.username.toUpperCase() },
    { id: 'existing', username: 'another-parent', email: newHouseholdMember.email.toUpperCase() },
  ]) {
    const h = await scopedHarness();
    h.replies.push(jsonReply(householdAdmin), householdPage([existing]));
    await assert.rejects(h.mealie.api.createHouseholdMember(newHouseholdMember, memberScope(), householdAdmin), memberError('duplicate'));
    assert.deepEqual(h.requests.map(request => request.options?.method ?? 'GET'), ['GET', 'GET']);
  }
});

test('household creation sends current group and household names, creates an ordinary account, and confirms persisted membership', async () => {
  const h = await scopedHarness();
  h.replies.push(jsonReply(householdAdmin), householdPage([]),
    jsonReply(createdHouseholdMember, 201), householdPage([createdHouseholdMember]));
  const created = await h.mealie.api.createHouseholdMember(newHouseholdMember, memberScope(), householdAdmin);
  assert.equal(created.id, createdHouseholdMember.id);
  assert.equal('password' in created, false, 'The returned profile must strip even an unexpected echoed password');
  assert.deepEqual(h.requests.map(request => request.options?.method ?? 'GET'), ['GET', 'GET', 'POST', 'GET']);
  assert.deepEqual(h.requests.map(request => new URL(request.url).pathname), [
    '/api/users/self', '/api/households/members', '/api/admin/users', '/api/households/members',
  ]);
  assert.equal(new URL(h.requests[1].url).searchParams.get('perPage'), '-1');
  assert.deepEqual(JSON.parse(String(h.requests[2].options?.body)), {
    ...newHouseholdMember, group: householdAdmin.group, household: householdAdmin.household,
    authMethod: 'Mealie', admin: false, canInvite: false, canManage: false, canManageHousehold: false, canOrganize: false,
  });
  assert.equal(h.replies.length, 0, 'Success requires the server readback after the single POST');
  assert.ok([...h.secure.values(), ...h.storage.values()].every(value => !value.includes(newHouseholdMember.password)),
    'Creating a member must not save their password or replace the active account');
  assert.equal(await h.mealie.getToken(), originalSession.token);
});

for (const [status, code] of [[409, 'duplicate'], [403, 'forbidden']] as const) {
  test(`household creation sanitizes server ${status} without retrying the POST`, async () => {
    const h = await scopedHarness();
    h.replies.push(jsonReply(householdAdmin), householdPage([]), jsonReply({ detail: newHouseholdMember.password }, status));
    await assert.rejects(h.mealie.api.createHouseholdMember(newHouseholdMember, memberScope(), householdAdmin), memberError(code));
    assert.deepEqual(h.requests.map(request => request.options?.method ?? 'GET'), ['GET', 'GET', 'POST']);
  });
}

const unconfirmedMemberReplies: Array<[string, () => Response | Error]> = [
  ['another group', () => jsonReply({ ...createdHouseholdMember, groupId: '44444444-4444-4444-8444-444444444444' }, 201)],
  ['another household', () => jsonReply({ ...createdHouseholdMember, householdId: '44444444-4444-4444-8444-444444444444' }, 201)],
  ['another username', () => jsonReply({ ...createdHouseholdMember, username: 'another-parent' }, 201)],
  ['another email', () => jsonReply({ ...createdHouseholdMember, email: 'another@synthetic.example' }, 201)],
  ...['admin', 'canInvite', 'canManage', 'canManageHousehold', 'canOrganize'].map<[string, () => Response]>(permission => [
    `elevated ${permission}`, () => jsonReply({ ...createdHouseholdMember, [permission]: true }, 201),
  ]),
  ['missing permission confirmation', () => {
    const { canManageHousehold: _permission, ...incomplete } = createdHouseholdMember;
    return jsonReply(incomplete, 201);
  }],
  ['validation reply echoing input', () => jsonReply({ detail: { input: newHouseholdMember } }, 422)],
  ['proxy HTML', () => new Response(`<html>${newHouseholdMember.password}</html>`, { headers: { 'content-type': 'text/html' } })],
  ['empty success', () => new Response(null, { status: 204 })],
  ['lost response', () => new Error(`Synthetic lost reply: ${newHouseholdMember.password}`)],
];
for (const [description, reply] of unconfirmedMemberReplies) {
  test(`household creation treats ${description} as unconfirmed and exposes no submitted password`, async () => {
    const h = await scopedHarness();
    h.replies.push(jsonReply(householdAdmin), householdPage([]), reply());
    await assert.rejects(h.mealie.api.createHouseholdMember(newHouseholdMember, memberScope(), householdAdmin), memberError('unconfirmed'));
    assert.deepEqual(h.requests.map(request => request.options?.method ?? 'GET'), ['GET', 'GET', 'POST'],
      'An uncertain POST must never be retried automatically');
  });
}

test('a POST acknowledgement alone cannot confirm membership missing or mismatched in the household readback', async () => {
  for (const persisted of [
    [], [{ ...createdHouseholdMember, id: 'another-user' }],
    [{ ...createdHouseholdMember, groupId: '44444444-4444-4444-8444-444444444444' }],
    [{ ...createdHouseholdMember, householdId: '44444444-4444-4444-8444-444444444444' }],
    [{ ...createdHouseholdMember, username: 'another-parent' }],
  ]) {
    const h = await scopedHarness();
    h.replies.push(jsonReply(householdAdmin), householdPage([]), jsonReply(createdHouseholdMember, 201), householdPage(persisted));
    await assert.rejects(h.mealie.api.createHouseholdMember(newHouseholdMember, memberScope(), householdAdmin), memberError('unconfirmed'));
    assert.deepEqual(h.requests.map(request => request.options?.method ?? 'GET'), ['GET', 'GET', 'POST', 'GET']);
  }
});

test('a failed persisted-membership read remains unconfirmed without exposing its raw error or repeating creation', async () => {
  const h = await scopedHarness();
  h.replies.push(jsonReply(householdAdmin), householdPage([]), jsonReply(createdHouseholdMember, 201),
    jsonReply({ detail: newHouseholdMember.password }, 503));
  await assert.rejects(h.mealie.api.createHouseholdMember(newHouseholdMember, memberScope(), householdAdmin), memberError('unconfirmed'));
  assert.deepEqual(h.requests.map(request => request.options?.method ?? 'GET'), ['GET', 'GET', 'POST', 'GET']);
});

for (const failure of scopeFailures) {
  for (const after of ['self', 'members'] as const) {
    test(`a captured ${failure} scope changing after the ${after} read dispatches no household creation`, async () => {
      const h = await scopedHarness();
      let current = true;
      const scope: Mealie.ShoppingRequestScope = { ...originalSession, isCurrent: () => current };
      const self = jsonReply(householdAdmin);
      const members = householdPage([]);
      h.replies.push(self, members);
      h.replyEffects.set(after === 'self' ? self : members, async () => {
        if (failure === 'server') await h.mealie.saveServerUrl('https://synthetic-other-server.example');
        if (failure === 'token') await h.mealie.saveToken('synthetic-other-account-token');
        if (failure === 'unmounted') current = false;
      });
      await assert.rejects(h.mealie.api.createHouseholdMember(newHouseholdMember, scope, householdAdmin), error => {
        assert.ok(error instanceof householdMembers.HouseholdMemberError);
        assert.equal(String(error).includes(newHouseholdMember.password), false);
        return true;
      });
      assert.equal(h.requests.length, after === 'self' ? 1 : 2);
      assert.ok(h.requests.every(request => !request.options?.method || request.options.method === 'GET'),
        'Every asynchronous read must preserve the captured account before the POST dispatch');
    });
  }
}

test('an account switch after an acknowledged member POST reports uncertainty without any request under the next account', async () => {
  const h = await scopedHarness();
  const createdReply = jsonReply(createdHouseholdMember, 201);
  h.replies.push(jsonReply(householdAdmin), householdPage([]), createdReply);
  h.replyEffects.set(createdReply, () => h.mealie.saveToken('synthetic-other-account-token'));
  await assert.rejects(h.mealie.api.createHouseholdMember(newHouseholdMember, memberScope(), householdAdmin), memberError('unconfirmed'));
  assert.deepEqual(h.requests.map(request => request.options?.method ?? 'GET'), ['GET', 'GET', 'POST']);
  assert.ok(h.requests.every(request => new Headers(request.options?.headers).get('Authorization') === `Bearer ${originalSession.token}`));
});


test('real planning API checks the day before POST or PUT and never writes an occupied main meal', async () => {
  const h = harness();
  await h.mealie.saveServerUrl(originalSession.serverUrl); await h.mealie.saveToken(originalSession.token);
  const entry: MealPlanEntry = { id: 4, date: '2026-10-27', entryType: 'lunch', title: 'Synthetic existing lunch', groupId: 'g', householdId: 'h', userId: 'u' };
  const reply = (items: MealPlanEntry[]) => new Response(JSON.stringify({ page: 1, per_page: -1, total: items.length, total_pages: 1, items }), { headers: { 'content-type': 'application/json' } });
  const revision = mealPlanChanges.getMealPlanRevision();
  h.replies.push(reply([entry]));
  await assert.rejects(h.mealie.api.createMealPlan({ date: entry.date, entryType: 'lunch', recipeId: 'new' }), /mealOccupied/);
  assert.equal(h.requests.length, 1); assert.equal(h.requests[0].options?.method ?? 'GET', 'GET');
  h.replies.push(reply([entry]));
  await assert.rejects(h.mealie.api.updateMealPlan(9, { ...entry, id: 9 }), /mealOccupied/);
  assert.equal(h.requests.length, 2);
  assert.equal(mealPlanChanges.getMealPlanRevision(), revision, 'Occupied slots do not invalidate the displayed planning');
  h.replies.push(reply([]), new Response(JSON.stringify({ ...entry, id: 5, recipeId: 'new' }), { headers: { 'content-type': 'application/json' } }));
  const created = await h.mealie.api.createMealPlan({ date: entry.date, entryType: 'lunch', recipeId: 'new' });
  assert.equal(created.id, 5); assert.equal(h.requests.at(-1)?.options?.method, 'POST');
  assert.equal(mealPlanChanges.getMealPlanRevision(), revision + 1);
});

test('planning and embedded recipe mutations invalidate the planning once after confirmed success', async () => {
  const h = harness();
  const entry: MealPlanEntry = { id: 80, date: '2026-10-27', entryType: 'snack', groupId: 'g', householdId: 'h', userId: 'u' };
  const recipe = { id: 'recipe', slug: 'recipe', name: 'Updated recipe', userId: 'u', groupId: 'g' };
  type PlanningWriteReply = MealPlanEntry | typeof recipe | { image: string };
  const json = (value: PlanningWriteReply) => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
  const mutations = [
    { name: 'create planning entry', reply: json(entry), write: () => h.mealie.api.createMealPlan({ date: entry.date, entryType: 'snack', recipeId: 'recipe' }) },
    { name: 'update planning entry', reply: json(entry), write: () => h.mealie.api.updateMealPlan(entry.id, entry) },
    { name: 'delete planning entry', reply: new Response(null, { status: 204 }), write: () => h.mealie.api.deleteMealPlan(entry.id) },
    { name: 'update recipe summary', reply: json(recipe), write: () => h.mealie.api.updateRecipe('recipe', { name: recipe.name }) },
    { name: 'delete recipe', reply: new Response(null, { status: 204 }), write: () => h.mealie.api.deleteRecipe('recipe') },
    { name: 'update recipe image', reply: json({ image: 'updated-image' }), write: () => h.mealie.api.updateRecipeImage('recipe', 'file:///synthetic.png') },
  ];
  for (const mutation of mutations) {
    const revision = mealPlanChanges.getMealPlanRevision();
    let release!: () => void;
    let received!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const reachedServer = new Promise<void>(resolve => { received = resolve; });
    h.replyEffects.set(mutation.reply, () => { received(); return pending; });
    h.replies.push(mutation.reply);
    const writing = mutation.write();
    await reachedServer;
    assert.equal(mealPlanChanges.getMealPlanRevision(), revision, `${mutation.name} must wait for server confirmation`);
    release();
    await writing;
    assert.equal(mealPlanChanges.getMealPlanRevision(), revision + 1, `${mutation.name} invalidates exactly once`);
  }
});

test('reading recipes and planning leaves the current planning snapshot valid', async () => {
  const h = harness();
  const revision = mealPlanChanges.getMealPlanRevision();
  h.replies.push(new Response(JSON.stringify({ id: 'recipe', slug: 'recipe', name: 'Unchanged recipe', userId: 'u', groupId: 'g' })));
  await h.mealie.api.getRecipe('recipe');
  h.replies.push(new Response(JSON.stringify({ page: 1, per_page: -1, total: 0, total_pages: 1, items: [] })));
  await h.mealie.api.getMealPlans('2026-10-26', '2026-11-01');
  h.replies.push(new Response('[]'));
  await h.mealie.api.getTodayMeals();
  assert.equal(mealPlanChanges.getMealPlanRevision(), revision);
  assert.equal(h.requests.length, 3);
});

test('failed planning and recipe mutations never invalidate the current planning snapshot', async () => {
  const h = harness();
  const entry: MealPlanEntry = { id: 81, date: '2026-10-27', entryType: 'snack', groupId: 'g', householdId: 'h', userId: 'u' };
  const writes = [
    () => h.mealie.api.createMealPlan({ date: entry.date, entryType: 'snack', recipeId: 'recipe' }),
    () => h.mealie.api.updateMealPlan(entry.id, entry),
    () => h.mealie.api.deleteMealPlan(entry.id),
    () => h.mealie.api.updateRecipe('recipe', { name: 'Rejected recipe name' }),
    () => h.mealie.api.deleteRecipe('recipe'),
    () => h.mealie.api.updateRecipeImage('recipe', 'file:///synthetic.png'),
  ];
  const revision = mealPlanChanges.getMealPlanRevision();
  for (const write of writes) {
    h.replies.push(new Response('Synthetic rejected write', { status: 500 }));
    await assert.rejects(write(), /500/);
    assert.equal(mealPlanChanges.getMealPlanRevision(), revision);
    h.replies.push(new Response('<html>Unconfirmed response</html>', { status: 200 }));
    await assert.rejects(write(), /JSON invalide/);
    assert.equal(mealPlanChanges.getMealPlanRevision(), revision);
  }
  assert.equal(h.requests.length, writes.length * 2, 'Failures never retry a write automatically');
  h.replies.push(new Response('{"image":42}'));
  await assert.rejects(h.mealie.api.updateRecipeImage('recipe', 'file:///synthetic.png'), /format inattendu/);
  h.replies.push(new Response(JSON.stringify({ ...entry, entryType: 'unknown' })));
  await assert.rejects(h.mealie.api.createMealPlan({ date: entry.date, entryType: 'snack' }), /format inattendu/);
  assert.equal(mealPlanChanges.getMealPlanRevision(), revision, 'Valid JSON with an invalid schema is not a confirmed mutation');
});

test('recipe tag filters are read-only GET queries; several tags ask Mealie for recipes carrying all of them', async () => {
  const h = harness();
  await h.mealie.saveServerUrl(originalSession.serverUrl); await h.mealie.saveToken(originalSession.token);
  const empty = { items: [], page: 1, per_page: 50, total: 0, total_pages: 0 };
  h.replies.push(Response.json(empty), Response.json(empty));
  await h.mealie.api.getRecipes({ tags: ['healthy', 'quick'], requireAllTags: true, categories: ['dinner'], search: 'soup' });
  await h.mealie.api.getRecipes({ tags: [], requireAllTags: true });
  const [both, none] = h.requests.map(request => new URL(request.url).searchParams);
  assert.deepEqual(both.getAll('tags'), ['healthy', 'quick']);
  assert.equal(both.get('requireAllTags'), 'true');
  assert.deepEqual(both.getAll('categories'), ['dinner']);
  assert.equal(both.get('requireAllCategories'), null, 'categories keep matching any selected value');
  assert.equal(both.get('search'), 'soup');
  assert.equal(none.get('requireAllTags'), null, 'no tag means no tag condition');
  assert.ok(h.requests.every(request => new URL(request.url).pathname === '/api/recipes' && (request.options?.method ?? 'GET') === 'GET'));
});

test('confirmed recipe writes mark recipe lists stale; reads and failed writes do not', async () => {
  const h = harness();
  await h.mealie.saveServerUrl(originalSession.serverUrl); await h.mealie.saveToken(originalSession.token);
  const recipe = { id: 'recipe', slug: 'recipe', name: 'Updated recipe', userId: 'u', groupId: 'g' };
  const json = (value: typeof recipe) => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
  const start = recipeChanges.getRecipeRevision();
  h.replies.push(json(recipe));
  await h.mealie.api.getRecipe('recipe');
  assert.equal(recipeChanges.getRecipeRevision(), start, 'Reading a recipe changes nothing');
  h.replies.push(new Response('Server error', { status: 500 }));
  await assert.rejects(h.mealie.api.updateRecipe('recipe', { name: recipe.name }));
  assert.equal(recipeChanges.getRecipeRevision(), start, 'A failed write changes nothing');
  h.replies.push(json(recipe));
  await h.mealie.api.updateRecipe('recipe', { name: recipe.name });
  assert.equal(recipeChanges.getRecipeRevision(), start + 1);
  h.replies.push(new Response(null, { status: 204 }));
  await h.mealie.api.deleteRecipe('recipe');
  assert.equal(recipeChanges.getRecipeRevision(), start + 2);
});

test('What can I make allows up to 20 missing foods and tools, as Mealie web does', async () => {
  // The API keeps only recipes missing at most 5 other foods by default: one chosen ingredient then found nothing.
  const h = harness();
  await h.mealie.saveServerUrl(originalSession.serverUrl); await h.mealie.saveToken(originalSession.token);
  h.replies.push(Response.json({ items: [] }));
  await h.mealie.api.getRecipeSuggestions({ foods: ['f1'], tools: [] });
  const url = new URL(h.requests[0].url);
  assert.equal(url.pathname, '/api/recipes/suggestions');
  assert.equal(url.searchParams.get('maxMissingFoods'), '20');
  assert.equal(url.searchParams.get('maxMissingTools'), '20');
  assert.equal(url.searchParams.get('limit'), '20');
  assert.deepEqual(url.searchParams.getAll('foods'), ['f1']);
});
