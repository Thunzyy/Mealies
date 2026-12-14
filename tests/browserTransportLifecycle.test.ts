import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as zod from 'zod';
import * as base64 from 'base64-js';
import type * as Transport from '../src/lib/browserTransport';
import * as core from '../src/lib/browserTransportCore';
import * as nativeMultipart from '../src/lib/nativeMultipart';

// Exercise the real transport state machine without loading React Native or
// touching device storage. URLs, credentials and replies are synthetic.
const source = ts.transpileModule(
  readFileSync(new URL('../src/lib/browserTransport.ts', import.meta.url), 'utf8'),
  {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}},
).outputText;
const KEY = 'mealie_mobile.browser_transport';
const serverA = 'https://server-a.example.test';
const serverB = 'https://server-b.example.test';

function harness(saved?: string) {
  const stored = new Map<string, string>(saved ? [[KEY, saved]] : []);
  const direct: Array<{url: string; init: RequestInit}> = [];
  const bridged: Array<core.BrowserRequest> = [];
  const state = {hostServer: '', resetCount: 0, cancelLogin: false};
  const storage = {
    getItem: async (key: string) => stored.get(key) ?? null,
    setItem: async (key: string, value: string) => { stored.set(key, value); },
    removeItem: async (key: string) => { stored.delete(key); },
  };
  const exports = {};
  const dependencies = new Map<string, object>(Object.entries({
    '@react-native-async-storage/async-storage': {__esModule: true, default: storage},
    './browserTransportCore': core,
    '../i18n': {__esModule: true, default: {t: (key: string) => key}},
    './nativeMultipart': nativeMultipart,
    zod,
    'base64-js': base64,
    './proxySessionHeaders': {getProxyHeaderRecord: async () => ({})},
    'expo-file-system': {File: class {}},
    'expo/fetch': {fetch: async (url: string, init: RequestInit) => {
      direct.push({url, init});
      return new Response('{}', {headers: {'content-type': 'application/json'}});
    }},
  }));
  vm.runInNewContext(source, {
    exports, URL, Response, Headers, FormData, setTimeout, clearTimeout,
    require: (id: string) => {
      if (!dependencies.has(id)) throw new Error(`Unmocked native dependency: ${id}`);
      return dependencies.get(id);
    },
  });
  // SAFETY: the real TypeScript module was just executed into this exports
  // object; the tests below exercise its public methods against synthetic I/O.
  const transport = exports as typeof Transport;
  const unregister = transport.registerBrowserHost({
    activate: (server: string) => { state.hostServer = server; },
    signIn: async (server: string) => {
      state.hostServer = server;
      if (state.cancelLogin) throw new Error('Connexion annulée.');
      return 'synthetic-mealie-token';
    },
    reset: () => { state.hostServer = ''; state.resetCount++; },
    show: () => {},
    request: async (request: Omit<core.BrowserRequest, 'id'>) => {
      // The real WebView host applies this guard before injection.
      core.buildBrowserRequest(state.hostServer, 'synthetic-channel', {...request, id: 'test'});
      bridged.push({...request, id: 'test'});
      return {status: 200, body: '{}', contentType: 'application/json'};
    },
  });
  return {transport, stored, direct, bridged, state, unregister};
}

test('canceling a new server restores the previous browser host and usable session', async () => {
  const h = harness(serverA);
  await h.transport.restoreBrowserTransport();
  h.state.cancelLogin = true;
  await assert.rejects(h.transport.signInWithBrowser(serverB), /Connexion annulée/);
  assert.equal(h.transport.getBrowserServer(), serverA);
  assert.equal(h.state.hostServer, serverA);
  assert.equal(h.stored.get(KEY), serverA);
  await h.transport.browserRequest(`${serverA}/api/users/self`);
  assert.equal(h.bridged.length, 1);
});

test('canceling the first browser login removes its abandoned host', async () => {
  const h = harness();
  h.state.cancelLogin = true;
  await assert.rejects(h.transport.signInWithBrowser(serverA), /Connexion annulée/);
  assert.equal(h.transport.getBrowserServer(), '');
  assert.equal(h.state.hostServer, '');
  assert.equal(h.stored.has(KEY), false);
});

test('archive downloads on a token-only session stream through the native connection without opening the browser', async () => {
  const h = harness();
  const url = serverA + '/api/utils/download?token=synthetic';
  const headers = {Authorization: 'Bearer test-only', 'CF-Access-Client-Id': 'synthetic-proxy'};
  const bytes: number[] = [];
  assert.equal(await h.transport.downloadArchiveBytes(url, headers, () => true, part => bytes.push(...part)), 200);
  assert.equal(Buffer.from(bytes).toString(), '{}');
  assert.equal(h.direct.length, 1);
  assert.deepEqual(h.direct[0].init.headers, headers);
  assert.equal(h.direct[0].init.redirect, 'error');
  assert.equal(h.bridged.length, 0);
  await assert.rejects(h.transport.downloadArchiveBytes(url, headers, () => false, () => {}));
  assert.equal(h.direct.length, 1);
});

test('a queued bridge request rechecks account scope before injecting a staged mutation', async () => {
  const h = harness(serverA);
  let current = true;
  let inject: (() => boolean) | undefined;
  h.transport.registerBrowserHost({ activate: () => {}, reset: () => {}, show: () => {}, signIn: async () => '',
    request: async (_request, _progress, canSend) => {
      inject = canSend;
      return {status: 200, body: '{}', contentType: 'application/json'};
    },
  });
  await h.transport.restoreBrowserTransport();
  await h.transport.browserRequest(serverA + '/api/groups/migrations', {method: 'POST', isCurrent: () => current});
  assert.ok(inject);
  assert.ok(inject());
  current = false; assert.equal(inject(), false);
  current = true; await h.transport.clearBrowserTransport(); assert.equal(inject(), false);
});

test('successful login persists only the server and explicit logout clears routing', async () => {
  const h = harness();
  assert.equal(await h.transport.signInWithBrowser(`${serverA}/`), 'synthetic-mealie-token');
  assert.equal(h.stored.get(KEY), serverA);
  assert.equal([...h.stored.values()].some(value => value.includes('token')), false);
  await h.transport.clearBrowserTransport();
  assert.equal(h.transport.usesBrowserTransport(`${serverA}/api/recipes`), false);
  assert.equal(h.state.hostServer, '');
  assert.equal(h.stored.has(KEY), false);
});

test('a different server uses explicit Expo fetch with redirects disabled', async () => {
  const h = harness(serverA);
  await h.transport.restoreBrowserTransport();
  await h.transport.mealieFetch(`${serverB}/api/auth/token`, {
    method: 'POST', body: 'synthetic-only', redirect: 'follow',
  });
  assert.equal(h.bridged.length, 0);
  assert.equal(h.direct.length, 1);
  assert.equal(h.direct[0].init.redirect, 'error');
});

test('a browser login completed after logout cannot resurrect its server marker', async () => {
  const h = harness();
  let finish!: (token: string) => void;
  h.transport.registerBrowserHost({
    activate: () => {}, show: () => {}, reset: () => {}, request: async () => ({status: 200, body: '{}', contentType: 'application/json'}),
    signIn: () => new Promise<string>(resolve => { finish = resolve; }),
  });
  const login = h.transport.signInWithBrowser(serverA);
  await h.transport.clearBrowserTransport();
  finish('synthetic-late-token');
  await assert.rejects(login, /cloudflare\.replaced/);
  assert.equal(h.transport.getBrowserServer(), '');
  assert.equal(h.stored.has(KEY), false);
});

const quietHost = (token: string) => ({ activate: () => {}, reset: () => {}, show: () => {}, signIn: async () => token,
  request: async () => ({status: 200, body: '{}', contentType: 'application/json'}) });

test('an older provider unmounting late does not unregister the newer browser host', async () => {
  // Android can start a new React root before the previous one finishes unmounting.
  const h = harness();
  h.transport.registerBrowserHost(quietHost('token-from-new-root'));
  h.unregister();
  assert.equal(await h.transport.signInWithBrowser(serverA), 'token-from-new-root');
});

test('sign-in waits briefly for a browser host registered just after the tap', async () => {
  const h = harness();
  h.unregister();
  const login = h.transport.signInWithBrowser(serverA);
  setTimeout(() => h.transport.registerBrowserHost(quietHost('token-after-remount')), 50);
  assert.equal(await login, 'token-after-remount');
});

test('sign-in still reports an unavailable browser when no host ever registers', async () => {
  const h = harness();
  h.unregister();
  await assert.rejects(h.transport.signInWithBrowser(serverA), /cloudflare\.unavailable/);
});
