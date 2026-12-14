import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import type { BrowserRequest } from '../src/lib/browserTransportCore';
import { bridgeMessageSchema, parseJson } from '../src/lib/mealieSchemas';
import { buildBrowserBootstrap, buildBrowserRequest, httpsUpgrade, isApiUrl, isServerUrl, normalizeBrowserServer, TRANSFER_CHUNK_BYTES } from '../src/lib/browserTransportCore';

const server = 'https://mealie.example.test';
const channel = 'test-channel';

test('Browser sign-in upgrades to HTTPS and drops embedded credentials, queries and fragments', () => {
  assert.equal(normalizeBrowserServer(`${server}/`), server);
  assert.equal(normalizeBrowserServer('http://mealie.example.test'), server);
  assert.equal(normalizeBrowserServer('http://localhost:9000/'), 'https://localhost:9000');
  for (const value of ['https://user:password@mealie.example.test', 'http://user@mealie.example.test', `${server}?key=secret`, `${server}#token`]) {
    assert.equal(normalizeBrowserServer(value), server);
  }
  for (const value of ['ftp://mealie.example.test', 'not a url']) assert.throws(() => normalizeBrowserServer(value));
});

test('API allowlist matches exact origin and subpath, not hostname prefixes or encoded traversal', () => {
  assert.equal(isApiUrl(`${server}/api/recipes`, server), true);
  assert.equal(isApiUrl(`${server}/sub/api/recipes`, `${server}/sub`), true);
  for (const value of [`${server}.evil.test/api/recipes`, 'https://evil.test/api/recipes', `${server}/api/../login`, `${server}/api/%2e%2e/login`, `${server}/submarine/api/recipes`, `https://user:pass@mealie.example.test/api/recipes`]) {
    assert.equal(isApiUrl(value, `${server}/sub`), false);
  }
  assert.equal(isServerUrl(`${server}/login`, server), true);
  assert.equal(httpsUpgrade(server), null, 'HTTPS is never downgraded');
  assert.equal(httpsUpgrade('http://localhost:9000'), 'https://localhost:9000');
});

interface PostedMessage { type: string; channel: string; id?: string; body?: string }
interface FetchReply {
  ok: boolean; status?: number; url?: string; headers?: Headers; body?: ReadableStream<Uint8Array>;
  text?: () => Promise<string>; json?: () => Promise<{items: never[]}>;
  clone?: () => {json: () => Promise<{access_token: string}>};
}
interface PageContext {
  location: {origin: string; href: string}; document: {cookie: string};
  fetch: (url: string, options?: RequestInit) => Promise<FetchReply>;
  __mealieMobileRequest?: (request: BrowserRequest) => Promise<void>;
  __mealieMobileProbe?: () => void;
}
function harness(origin = server) {
  const messages: PostedMessage[] = [];
  const requests: Array<{url: string; options: RequestInit}> = [];
  function Xhr() {}
  Xhr.prototype.open = function () {};
  const page: PageContext = {
    location: {origin, href: `${origin}/login`}, document: {cookie: ''},
    fetch: async (url, options = {}) => {
      requests.push({url, options});
      return {ok: true, status: 200, url, headers: new Headers({'content-type': 'application/json'}), text: async () => '{"items":[]}', json: async () => ({items: []})};
    },
  };
  class TestReader {
    result = ''; onload = () => {};
    async readAsDataURL(blob: Blob) { this.result = 'data:application/octet-stream;base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64'); this.onload(); }
  }
  const context = Object.assign(page, {URL, Blob, FormData, Uint8Array, TextDecoder, atob, XMLHttpRequest: Xhr, FileReader: TestReader,
    setTimeout, clearTimeout,
    ReactNativeWebView: {postMessage: (value: string) => messages.push(parseJson(value, bridgeMessageSchema))},
  });
  Object.assign(context, {window: context});
  vm.createContext(context);
  return {context, messages, requests,
    request: (request: BrowserRequest) => { assert.ok(context.__mealieMobileRequest); return context.__mealieMobileRequest(request); },
    probe: () => { assert.ok(context.__mealieMobileProbe); context.__mealieMobileProbe(); },
  };
}

test('bootstrap is inert on Cloudflare or identity provider origin', () => {
  const h = harness('https://team.cloudflareaccess.com');
  vm.runInContext(buildBrowserBootstrap(server, channel), h.context);
  assert.equal(h.messages.length, 0);
  assert.equal(h.context.__mealieMobileRequest, undefined);
  assert.equal(h.requests.length, 0);
});

test('bridge uses the WebView cookie jar and refuses redirects for authenticated API calls', async () => {
  const h = harness();
  vm.runInContext(buildBrowserBootstrap(server, channel), h.context);
  await h.request({id: '1', url: `${server}/api/users/self`, method: 'GET', headers: {Authorization: 'Bearer synthetic-token'}});
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].options.credentials, 'include');
  assert.equal(h.requests[0].options.redirect, 'error');
  assert.equal(h.messages.at(-1)?.type, 'response');
  assert.equal(h.messages.at(-1)?.channel, channel);
});

test('bridge rejects a cross-origin request both before injection and inside the page', async () => {
  const request = {id: 'x', url: 'https://evil.test/api/users/self', method: 'GET', headers: {Authorization: 'Bearer synthetic-token'}};
  assert.throws(() => buildBrowserRequest(server, channel, request));
  const h = harness(); vm.runInContext(buildBrowserBootstrap(server, channel), h.context);
  await h.request(request);
  assert.equal(h.requests.length, 0);
  assert.equal(h.messages.at(-1)?.type, 'error');
});

test('request injection has a second origin and session guard after a navigation', () => {
  const h = harness();
  vm.runInContext(buildBrowserBootstrap(server, channel), h.context);
  h.context.location.origin = 'https://team.cloudflareaccess.com';
  vm.runInContext(buildBrowserRequest(server, channel, {id: 'x', url: `${server}/api/users/self`, method: 'GET', headers: {Authorization: 'Bearer synthetic-token'}}), h.context);
  assert.equal(h.requests.length, 0);
});

test('a migration larger than 15 MiB crosses in acknowledged blocks and is posted exactly once', async () => {
  const h = harness();
  vm.runInContext(buildBrowserBootstrap(server, channel), h.context);
  const url = server + '/api/groups/migrations', key = 'upload-1';
  const request = {id: 'migration', url, method: 'POST', headers: {}};
  const size = 16 * 1024 * 1024 + 13;
  for (let offset = 0; offset < size; offset += TRANSFER_CHUNK_BYTES) {
    const bytes = Buffer.alloc(Math.min(TRANSFER_CHUNK_BYTES, size - offset), (offset / TRANSFER_CHUNK_BYTES) % 251);
    const transfer = {kind: 'append' as const, key, size, offset, data: bytes.toString('base64')};
    await h.request({...request, transfer});
    assert.equal(h.messages.at(-1)?.body, String(offset + bytes.length));
    if (offset === 0) {
      await h.request({...request, transfer}); // duplicate must not corrupt the staged file.
      assert.equal(h.messages.at(-1)?.type, 'error');
    }
  }
  assert.equal(h.requests.length, 0);
  const parts = [{name: 'archive', fileKey: key, filename: 'recipes.zip', mime: 'application/zip'}];
  await h.request({...request, url: server + '/api/recipes', parts});
  assert.equal(h.messages.at(-1)?.type, 'error');
  await h.request({...request, parts});
  assert.equal(h.requests.length, 1);
  const body = h.requests[0].options.body;
  assert.ok(body instanceof FormData);
  const received = body.get('archive');
  assert.ok(received instanceof Blob);
  assert.equal(received.size, size);
  const bytes = new Uint8Array(await received.arrayBuffer());
  for (let offset = 0; offset < size; offset += TRANSFER_CHUNK_BYTES) assert.equal(bytes[offset], (offset / TRANSFER_CHUNK_BYTES) % 251);
  await h.request({...request, parts});
  assert.equal(h.messages.at(-1)?.type, 'error');
  assert.equal(h.requests.length, 1);
});

test('archive reader streams over 20 MiB without a length header and discards the transfer at EOF', async () => {
  const h = harness();
  const size = 21 * 1024 * 1024 + 3;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const remaining = size - sent;
      if (!remaining) { controller.close(); return; }
      const bytes = new Uint8Array(Math.min(35137, remaining));
      for (let i = 0; i < bytes.length; i++) bytes[i] = (sent + i) % 251;
      sent += bytes.length; controller.enqueue(bytes);
    },
  });
  let fetches = 0, sent = 0;
  h.context.fetch = async () => { fetches++; return {ok: true, status: 200, headers: new Headers(), body}; };
  vm.runInContext(buildBrowserBootstrap(server, channel), h.context);
  const request = {id: 'archive', url: server + '/api/utils/download?token=synthetic', method: 'GET', headers: {}}, key = 'download-1';
  await h.request({...request, transfer: {kind: 'download', key}});
  let read = 0;
  while (read < size) {
    await h.request({...request, transfer: {kind: 'read', key, offset: read}});
    const chunk = h.messages.pop();
    assert.equal(chunk?.type, 'response');
    const bytes = Buffer.from(chunk?.body || '', 'base64');
    assert.equal(bytes.length, Math.min(TRANSFER_CHUNK_BYTES, size - read));
    assert.equal(bytes[0], read % 251);
    read += bytes.length;
    assert.equal(bytes[bytes.length - 1], (read - 1) % 251);
  }
  await h.request({...request, transfer: {kind: 'read', key, offset: read}});
  assert.equal(h.messages.at(-1)?.body, '');
  await h.request({...request, transfer: {kind: 'read', key, offset: read}});
  assert.equal(h.messages.at(-1)?.type, 'error');
  assert.equal(fetches, 1);
});

test('HTML from an access gate is reported as session renewal, never as recipe data', async () => {
  const h = harness();
  h.context.fetch = async () => ({ok: true, status: 200, headers: new Headers({'content-type': 'text/html'}), text: async () => '<html>Access</html>'});
  vm.runInContext(buildBrowserBootstrap(server, channel), h.context);
  await h.request({id: 'x', url: `${server}/api/recipes`, method: 'GET', headers: {}});
  assert.ok(h.messages.some(message => message.type === 'access-required'));
  assert.equal(h.messages.at(-1)?.type, 'error');
});

test('Mealie refresh probe reads only its own named cookie and never exports Cloudflare cookies', async () => {
  const h = harness();
  h.context.document.cookie = 'CF_Authorization=do-not-export; auth._token.local=Bearer%20synthetic-mealie; unrelated=secret';
  vm.runInContext(buildBrowserBootstrap(server, channel), h.context);
  h.probe();
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(new Headers(h.requests[0].options.headers).get('Authorization'), 'Bearer synthetic-mealie');
  assert.ok(!JSON.stringify(h.messages).includes('do-not-export'));
  assert.ok(!JSON.stringify(h.messages).includes('unrelated'));
});

test('Mealie 3.17 cookie name takes precedence over the legacy Nuxt token', async () => {
  const h = harness();
  h.context.document.cookie = 'auth._token.local=old; mealie.access_token=synthetic-current-token';
  vm.runInContext(buildBrowserBootstrap(server, channel), h.context);
  h.probe();
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(new Headers(h.requests[0].options.headers).get('Authorization'), 'Bearer synthetic-current-token');
});

test('manual browser confirmation reports a failed session probe to the native toolbar', async () => {
  const h = harness();
  h.context.fetch = async url => ({ok: false, status: 401, url, headers: new Headers(), text: async () => ''});
  vm.runInContext(buildBrowserBootstrap(server, channel), h.context);
  h.probe();
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.deepEqual(h.messages.at(-1), {type: 'probe-failed', channel});
});

test('only Mealie auth responses can supply a native session token', async () => {
  const h = harness();
  let responseUrl = `${server}/api/auth/token`;
  h.context.fetch = async () => ({ok: true, url: responseUrl, clone: () => ({json: async () => ({access_token: 'synthetic-mealie-token'})})});
  vm.runInContext(buildBrowserBootstrap(server, channel), h.context);
  await h.context.fetch(`${server}/api/auth/token`);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(h.messages.filter(message => message.type === 'token').length, 1);
  responseUrl = 'https://identity.example.test/api/auth/token';
  await h.context.fetch(responseUrl);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(h.messages.filter(message => message.type === 'token').length, 1);
});

test('multipart sends file bytes and text fields using a browser-generated boundary', async () => {
  const h = harness();
  vm.runInContext(buildBrowserBootstrap(server, channel), h.context);
  await h.request({id: 'upload', url: `${server}/api/recipes/synthetic/image`, method: 'PUT', headers: {}, parts: [
    {name: 'image', base64: btoa('synthetic file'), filename: 'photo.txt', mime: 'text/plain'},
    {name: 'extension', value: 'txt'},
  ]});
  const form = h.requests[0].options.body;
  assert.ok(form instanceof FormData);
  assert.equal(form.get('extension'), 'txt');
  const file = form.get('image');
  assert.ok(file instanceof Blob);
  assert.equal(await file.text(), 'synthetic file');
  assert.equal(new Headers(h.requests[0].options.headers).get('Content-Type'), null);
});

test('streaming imports deliver progress before their final response', async () => {
  const h = harness();
  h.context.fetch = async () => ({ok: true, status: 200, headers: new Headers({'content-type': 'text/event-stream'}), body: new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('event: progress\ndata: {"message":"Lecture"}\n\n'));
      controller.enqueue(new TextEncoder().encode('event: done\ndata: {"slug":"synthetic"}\n\n'));
      controller.close();
    },
  })});
  vm.runInContext(buildBrowserBootstrap(server, channel), h.context);
  await h.request({id: 'import', url: `${server}/api/recipes/create/url/stream`, method: 'POST', headers: {}, body: '{}', responseType: 'sse'});
  const events = h.messages.filter(message => message.id === 'import');
  assert.deepEqual(events.map(event => event.type), ['progress', 'progress', 'response']);
  assert.ok(String(events.at(-1)?.body).includes('"slug":"synthetic"'));
});
