import { fetch as expoFetch } from 'expo/fetch';
import i18n from '../i18n';
import { fromByteArray, toByteArray } from 'base64-js';
import { z } from 'zod';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getProxyHeaderRecord } from './proxySessionHeaders';
import { NativeMultipart, normalizeNativeMultipart } from './nativeMultipart';
import { File, FileMode } from 'expo-file-system';
import { isApiUrl, normalizeBrowserServer, TRANSFER_CHUNK_BYTES } from './browserTransportCore';
import type { BrowserPart, BrowserRequest } from './browserTransportCore';

export interface MealieRequestInit extends Omit<RequestInit, 'body'> { body?: RequestInit['body'] | NativeMultipart; isCurrent?: () => boolean }

const KEY = 'mealie_mobile.browser_transport';
export interface BrowserReply { status: number; body: string; contentType: string }
export interface BrowserHost {
  activate: (server: string, interactive: boolean) => void;
  request: (request: Omit<BrowserRequest, 'id'>, onProgress?: (block: string) => void, canSend?: () => boolean) => Promise<BrowserReply>;
  signIn: (server: string) => Promise<string>;
  show: (path?: string, onClose?: () => void) => void;
  reset: () => void;
}
let host: BrowserHost | null = null;
let activeServer = '';
let browserRevision = 0;
const hostWaiters = new Set<() => void>();
// A sign-in tapped while Android swaps React roots waits for the new bridge instead of failing.
const HOST_WAIT_MS = 3000;
/** Returns the matching unregister: a root that unmounts after its replacement mounted leaves the new bridge in place. */
export function registerBrowserHost(value: BrowserHost) {
  host = value;
  hostWaiters.forEach(wake => wake());
  return () => { if (host === value) host = null; };
}
function waitForHost(): Promise<BrowserHost | null> {
  return new Promise(resolve => {
    const done = () => { clearTimeout(timer); hostWaiters.delete(done); resolve(host); };
    const timer = setTimeout(done, HOST_WAIT_MS);
    hostWaiters.add(done);
  });
}
export function usesBrowserTransport(url: string) { return !!activeServer && isApiUrl(url, activeServer); }
export function getBrowserServer() { return activeServer; }

export async function restoreBrowserTransport() {
  const saved = await AsyncStorage.getItem(KEY);
  if (saved && host) {
    activeServer = normalizeBrowserServer(saved);
    host.activate(activeServer, false);
  }
}
export async function signInWithBrowser(server: string) {
  // Stay synchronous when the bridge exists, so a logout racing this call still wins.
  const browser = host ?? await waitForHost();
  if (!browser) throw new Error(i18n.t('cloudflare.unavailable'));
  const normalized = normalizeBrowserServer(server);
  const previous = activeServer;
  const revision = ++browserRevision;
  activeServer = normalized;
  try {
    const token = await browser.signIn(normalized);
    if (revision !== browserRevision) throw new Error(i18n.t('cloudflare.replaced'));
    await AsyncStorage.setItem(KEY, normalized);
    return token;
  } catch (error) {
    if (revision === browserRevision) {
      activeServer = previous;
      if (previous) host?.activate(previous, false);
      else host?.reset();
    }
    throw error;
  }
}
export function openMealieBrowser(path?: string, onClose?: () => void) { host?.show(path, onClose); }
export async function clearBrowserTransport() {
  browserRevision++;
  activeServer = '';
  host?.reset();
  await AsyncStorage.removeItem(KEY);
}

let transferSequence = 0;
function nextTransferKey() { return 'file-' + Date.now() + '-' + ++transferSequence; }
function bridgeSession(url: string, isCurrent?: () => boolean) {
  const connected = host, revision = browserRevision;
  if (!connected || !usesBrowserTransport(url)) throw new Error('Connexion indisponible pour ce serveur.');
  const current = () => host === connected && browserRevision === revision && usesBrowserTransport(url) && (isCurrent?.() ?? true);
  return {
    send(request: Omit<BrowserRequest, 'id'>, progress?: (block: string) => void) {
      if (!current()) throw new Error('Session changed');
      return connected.request(request, progress, current);
    },
    async discard(key: string) {
      // The previous page expires its own staging if it has been replaced.
      if (host !== connected || browserRevision !== revision || !usesBrowserTransport(url)) return;
      await connected.request({url, method: 'GET', headers: {}, transfer: {kind: 'discard', key}}).catch(() => {});
    },
  };
}

export async function browserRequest(
  url: string, init: MealieRequestInit = {}, responseType: BrowserRequest['responseType'] = 'text', onProgress?: (block: string) => void,
): Promise<BrowserReply> {
  const session = bridgeSession(url, init.isCurrent);
  const staged: string[] = [];
  let body: string | undefined;
  let parts: BrowserPart[] | undefined;
  try {
    const textBody = z.string().safeParse(init.body);
    if (textBody.success) body = textBody.data;
    else if (init.body instanceof NativeMultipart) {
      parts = [];
      for (const part of init.body.parts) {
        if (!('file' in part)) { parts.push({name: part.name, value: part.value}); continue; }
        const file = new File(part.file.uri);
        const metadata = {name: part.name, filename: part.file.name, mime: part.file.type};
        const size = file.size;
        if (size <= TRANSFER_CHUNK_BYTES) {
          parts.push({...metadata, base64: await file.base64()}); continue;
        }
        const key = nextTransferKey();
        staged.push(key);
        const handle = file.open(FileMode.ReadOnly);
        try {
          for (let offset = 0; offset < size; offset += TRANSFER_CHUNK_BYTES) {
            const bytes = await handle.readBytes(Math.min(TRANSFER_CHUNK_BYTES, size - offset));
            const ack = await session.send({url, method: 'GET', headers: {}, transfer: {kind: 'append', key, offset, size, data: fromByteArray(bytes)}});
            if (ack.body !== String(offset + bytes.length)) throw new Error('Envoi incomplet.');
          }
        } finally { handle.close(); }
        parts.push({...metadata, fileKey: key});
      }
    } else if (init.body != null) throw new Error('Type de pièce jointe non pris en charge.');
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((value, key) => { headers[key] = value; });
    const result = await session.send({url, method: init.method ?? 'GET', headers, body, parts, responseType}, onProgress);
    staged.length = 0; // The browser consumed every part before its one network request.
    return result;
  } finally {
    for (const key of staged) await session.discard(key);
  }
}

/** Write an authenticated archive as bounded chunks without transporting cookies. */
export async function downloadArchiveBytes(url: string, headers: Record<string, string>, isCurrent: () => boolean, write: (bytes: Uint8Array) => void) {
  if (!isCurrent()) throw new Error('Session changed');
  if (usesBrowserTransport(url)) {
    const session = bridgeSession(url, isCurrent), key = nextTransferKey();
    let release = true;
    try {
      const info = await session.send({url, method: 'GET', headers, transfer: {kind: 'download', key}});
      if (info.status < 200 || info.status >= 300) { release = false; return info.status; }
      let offset = 0;
      for (;;) {
        const chunk = await session.send({url, method: 'GET', headers: {}, transfer: {kind: 'read', key, offset}});
        if (!isCurrent()) throw new Error('Session changed');
        if (!chunk.body) { release = false; break; } // EOF releases the reader on the browser side.
        if (chunk.body.length > 4 * Math.ceil(TRANSFER_CHUNK_BYTES / 3)) throw new Error('Bloc trop volumineux.');
        const bytes = toByteArray(chunk.body);
        write(bytes); offset += bytes.length;
      }
      return info.status;
    } finally { if (release) await session.discard(key); }
  }
  const response = await expoFetch(url, {headers, redirect: 'error'});
  if (!response.ok) return response.status;
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Archive illisible.');
  try {
    for (;;) {
      const chunk = await reader.read();
      if (!isCurrent()) throw new Error('Session changed');
      if (chunk.done) return response.status;
      if (chunk.value.length) write(chunk.value);
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

export async function mealieFetch(url: string, init: MealieRequestInit = {}): Promise<Response> {
  if (!usesBrowserTransport(url)) {
    const { isCurrent, body: input, ...options } = init;
    if (isCurrent && !isCurrent()) throw new Error('Session changed');
    const body = input instanceof NativeMultipart ? normalizeNativeMultipart(input, uri => new File(uri)) : input;
    return expoFetch(url, {...options, body, redirect: 'error'});
  }
  const result = await browserRequest(url, init);
  return new Response(result.status === 204 ? null : result.body, {status: result.status, headers: {'content-type': result.contentType}});
}

export async function authenticatedAsset(url: string, token: string): Promise<string> {
  if (usesBrowserTransport(url)) {
    const result = await browserRequest(url, {headers: {Authorization: `Bearer ${token}`}}, 'asset');
    return result.body;
  }
  const response = await mealieFetch(url, {headers: {...await getProxyHeaderRecord(), Authorization: `Bearer ${token}`}});
  if (!response.ok) throw new Error(`Média inaccessible (${response.status}).`);
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = z.string().safeParse(reader.result);
      if (result.success) resolve(result.data);
      else reject(new Error('Média illisible.'));
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
