/**
 * Pure bridge policy. Never send Mealie credentials to an identity provider.
 * The browser sign-in always runs over HTTPS: an `http://` address is upgraded,
 * and any user name, password, query or fragment is dropped instead of being sent.
 */
export function normalizeBrowserServer(value: string): string {
  const url = new URL(value.trim());
  if (url.protocol === 'http:') url.protocol = 'https:';
  if (url.protocol !== 'https:') throw new Error('Unsupported server address');
  url.username = ''; url.password = ''; url.search = ''; url.hash = '';
  return url.href.replace(/\/+$/, '');
}

export function isServerUrl(url: string, server: string): boolean {
  try {
    const target = new URL(url);
    const base = new URL(server);
    return target.origin === base.origin && !target.username && !target.password
      && (target.pathname === base.pathname || target.pathname.startsWith(`${base.pathname.replace(/\/$/, '')}/`));
  } catch { return false; }
}

export function isApiUrl(url: string, server: string): boolean {
  return isServerUrl(url, server) && new URL(url).pathname.startsWith(`${new URL(server).pathname.replace(/\/$/, '')}/api/`);
}

// A 405 is not evidence that HTTPS is unavailable. In particular, it must
// never cause passwords, proxy secrets or bearer tokens to be resent over HTTP.
export function httpsUpgrade(url: string): string | null {
  return url.startsWith('http://') ? `https://${url.slice(7)}` : null;
}

export const TRANSFER_CHUNK_BYTES = 192 * 1024;
export interface BrowserPart { name: string; value?: string; base64?: string; fileKey?: string; filename?: string; mime?: string }
export type BrowserTransfer =
  | { kind: 'append'; key: string; offset: number; size: number; data: string }
  | { kind: 'download' | 'discard'; key: string }
  | { kind: 'read'; key: string; offset: number };
export interface BrowserRequest {
  id: string; url: string; method: string; headers: Record<string, string>;
  body?: string; parts?: BrowserPart[]; transfer?: BrowserTransfer; responseType?: 'text' | 'asset' | 'sse';
}

/** Installed only on the chosen Mealie origin, before and after document load.
 * Cookies (including Access's HttpOnly cookie) stay in this WebView's cookie jar.
 * The only credential returned is Mealie's own API token, after explicit login.
 */
export function buildBrowserBootstrap(server: string, channel: string): string {
  const origin = new URL(server).origin;
  return `(function () {
    if (location.origin !== ${JSON.stringify(origin)}) return;
    if (window.__mealieMobileChannel === ${JSON.stringify(channel)}) {
      window.ReactNativeWebView.postMessage(JSON.stringify({channel: ${JSON.stringify(channel)}, type: 'ready'})); return;
    }
    window.__mealieMobileChannel = ${JSON.stringify(channel)};
    var post = function (value) { value.channel = ${JSON.stringify(channel)}; window.ReactNativeWebView.postMessage(JSON.stringify(value)); };
    var base = ${JSON.stringify(server)};
    var originalFetch = window.fetch.bind(window);
    var authPath = new URL(base).pathname.replace(/\\/$/, '') + '/api/auth/';
    var isTokenUrl = function (value) { try { var u = new URL(value, location.href); return u.origin === location.origin && u.pathname.indexOf(authPath) === 0; } catch (_) { return false; } };
    var inspectToken = function (value) {
      if (value && typeof value.access_token === 'string' && value.access_token.length > 10) post({type: 'token', token: value.access_token});
    };
    window.fetch = function () {
      var args = arguments;
      return originalFetch.apply(null, args).then(function (response) {
        if (response.ok && isTokenUrl(response.url)) response.clone().json().then(inspectToken).catch(function () {});
        return response;
      });
    };
    var originalOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      if (isTokenUrl(url)) this.addEventListener('load', function () {
        try { if (this.status >= 200 && this.status < 300 && isTokenUrl(this.responseURL)) inspectToken(this.responseType === 'json' ? this.response : JSON.parse(this.responseText)); } catch (_) {}
      });
      return originalOpen.apply(this, arguments);
    };
    window.__mealieMobileProbe = function () {
      // Mealie 3.17 uses mealie.access_token; older Nuxt auth uses
      // auth._token.local. Both are UI-readable. Access cookies are
      // never read. This also restores a pre-existing Mealie web session.
      var match = document.cookie.match(/(?:^|;\\s*)mealie\\.access_token=([^;]+)/) || document.cookie.match(/(?:^|;\\s*)auth\\._token\\.local=([^;]+)/);
      var token = match ? decodeURIComponent(match[1]) : '';
      var headers = {Accept: 'application/json'};
      if (token && token !== 'false') headers.Authorization = token.indexOf('Bearer ') === 0 ? token : 'Bearer ' + token;
      originalFetch(base + '/api/auth/refresh', {credentials: 'include', headers: headers, redirect: 'error'})
        .then(function (r) { if (!r.ok) throw new Error('Session unavailable'); return r.json(); })
        .then(inspectToken).catch(function () { post({type: 'probe-failed'}); });
    };
    // Staged blobs live only in this bridge closure. Each acknowledged message
    // contains at most one bounded block. Never retain the URL query or headers.
    var transfers = new Map(), blockSize = ${TRANSFER_CHUNK_BYTES};
    function discard(key) {
      var file = transfers.get(key);
      if (file) {
        clearTimeout(file.timer); transfers.delete(key);
        if (file.reader) file.reader.cancel().catch(function () {});
      }
    }
    function touch(key, file) {
      clearTimeout(file.timer);
      file.timer = setTimeout(function () { discard(key); }, 5 * 60000);
      transfers.set(key, file);
    }
    function decodeBlock(data) {
      var binary = atob(data), bytes = new Uint8Array(binary.length);
      for (var i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes;
    }
    function dataUrl(blob) {
      return new Promise(function (resolve, reject) { var reader = new FileReader(); reader.onload = function () { resolve(reader.result); }; reader.onerror = reject; reader.readAsDataURL(blob); });
    }
    window.__mealieMobileRequest = async function (request) {
      try {
        var target = new URL(request.url);
        if (target.origin !== location.origin || target.pathname.indexOf(new URL(base).pathname.replace(/\\/$/, '') + '/api/') !== 0) throw new Error('Destination API refusée.');
        var t = request.transfer;
        function reply(body, status, contentType) {
          post({type: 'response', id: request.id, status: status || 200, contentType: contentType || 'text/plain', body: body});
        }
        if (t) {
          var file = transfers.get(t.key);
          if (file && file.path !== target.pathname) throw new Error('Transfert invalide.');
          if (t.kind === 'discard') { discard(t.key); reply(''); return; }
          if (t.kind === 'append') {
            if (t.data.length > 4 * Math.ceil(blockSize / 3) || !Number.isSafeInteger(t.size) || t.size <= 0) throw new Error('Bloc invalide.');
            if (!file && t.offset === 0) file = {path: target.pathname, parts: [], offset: 0, size: t.size};
            if (!file || !file.parts || t.size !== file.size || file.offset !== t.offset) throw new Error('Position invalide.');
            var bytes = decodeBlock(t.data);
            if (bytes.length !== Math.min(blockSize, t.size - t.offset) || !bytes.length) throw new Error('Taille invalide.');
            file.parts.push(new Blob([bytes])); file.offset += bytes.length;
            touch(t.key, file); reply(String(file.offset)); return;
          }
          if (t.kind === 'read') {
            if (!file || (!file.blob && !file.reader) || file.offset !== t.offset) throw new Error('Position invalide.');
            touch(t.key, file);
            var block;
            if (file.reader) {
              // Pull on demand. Only the current network chunk plus one bounded
              // bridge block is retained, even without a Content-Length header.
              var pieces = [], size = 0;
              while (size < blockSize) {
                if (!file.pending || !file.pending.length) {
                  var next = await file.reader.read();
                  if (next.done) break;
                  file.pending = next.value;
                }
                var count = Math.min(blockSize - size, file.pending.length);
                pieces.push(file.pending.subarray(0, count));
                file.pending = file.pending.subarray(count); size += count;
              }
              block = new Blob(pieces);
            } else block = file.blob.slice(t.offset, t.offset + blockSize);
            if (!block.size) { discard(t.key); reply(''); return; }
            file.offset += block.size;
            var encoded = await dataUrl(block);
            reply(encoded.substring(encoded.indexOf(',') + 1)); return;
          }
          if (t.kind !== 'download' || file || request.method !== 'GET') throw new Error('Transfert invalide.');
        }
        var body = request.body;
        if (request.parts) {
          body = new FormData();
          request.parts.forEach(function (part) {
            if (part.fileKey !== undefined) {
              var staged = transfers.get(part.fileKey);
              if (!staged || !staged.parts || staged.path !== target.pathname || staged.offset !== staged.size) throw new Error('Fichier incomplet.');
              body.append(part.name, new Blob(staged.parts, {type: part.mime || 'application/octet-stream'}), part.filename || 'upload');
              discard(part.fileKey);
            } else if (part.base64 !== undefined) {
              body.append(part.name, new Blob([decodeBlock(part.base64)], {type: part.mime || 'application/octet-stream'}), part.filename || 'upload');
            } else body.append(part.name, part.value || '');
          });
        }
        var response = await originalFetch(request.url, {method: request.method, headers: request.headers, body: body, credentials: 'include', redirect: 'error'});
        var type = response.headers.get('content-type') || '';
        // An HTML error page with a 5xx status is the server or its tunnel being down, not Access expiry.
        if (type.indexOf('text/html') !== -1) {
          if (response.status >= 500) { post({type: 'server-unavailable'}); throw new Error('Serveur Mealie injoignable.'); }
          post({type: 'access-required'}); throw new Error('Session Cloudflare à renouveler.');
        }
        var text;
        if (t && t.kind === 'download') {
          if (!response.ok) { reply('', response.status, type); return; }
          if (response.body) touch(t.key, {path: target.pathname, reader: response.body.getReader(), offset: 0});
          else touch(t.key, {path: target.pathname, blob: await response.blob(), offset: 0});
          reply('', response.status, type); return;
        } else if (request.responseType === 'asset') {
          if (!response.ok) throw new Error('Chargement du média impossible (' + response.status + ').');
          var blob = await response.blob();
          if (blob.size > 20 * 1024 * 1024) throw new Error('Média de plus de 20 Mo : ouvrez Mealie complet.');
          text = await dataUrl(blob);
        } else if (request.responseType === 'sse' && response.ok && response.body) {
          var reader = response.body.getReader(), decoder = new TextDecoder(), pending = ''; text = '';
          while (true) {
            var chunk = await reader.read(); if (chunk.done) break;
            var decoded = decoder.decode(chunk.value, {stream: true}); text += decoded; pending += decoded;
            var blocks = pending.replace(/\\r\\n/g, '\\n').split('\\n\\n'); pending = blocks.pop();
            blocks.forEach(function (block) { post({type: 'progress', id: request.id, block: block}); });
          }
        } else text = await response.text();
        post({type: 'response', id: request.id, status: response.status, contentType: type, body: text});
      } catch (error) {
        // A rejected redirect commonly means Access expiry. A read-only probe
        // distinguishes that from an offline failure; never retry mutations.
        if (error && error.name === 'TypeError') {
          try {
            var probe = await originalFetch(base + '/api/app/about', {credentials: 'include', redirect: 'manual'});
            var html = (probe.headers.get('content-type') || '').indexOf('text/html') !== -1;
            if (probe.type === 'opaqueredirect') post({type: 'access-required'});
            else if (html && probe.status >= 500) post({type: 'server-unavailable'});
            else if (html) post({type: 'access-required'});
          } catch (_) {}
        }
        post({type: 'error', id: request.id, message: error.message || 'Connexion interrompue.'});
      }
    };
    post({type: 'ready'});
  })(); true;`;
}

export function buildBrowserRequest(server: string, channel: string, request: BrowserRequest): string {
  if (!isApiUrl(request.url, server)) throw new Error('Destination API refusée.');
  return `(function () { if (location.origin === ${JSON.stringify(new URL(server).origin)} && window.__mealieMobileChannel === ${JSON.stringify(channel)} && window.__mealieMobileRequest) window.__mealieMobileRequest(${JSON.stringify(request)}); })(); true;`;
}
