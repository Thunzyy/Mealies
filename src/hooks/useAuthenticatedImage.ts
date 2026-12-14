import { useEffect, useState } from 'react';
import type { ImageURISource } from 'react-native';
import { getProxyHeaderRecord, peekProxyHeaderRecord } from '../lib/proxySessionHeaders';
import { authenticatedAsset, usesBrowserTransport } from '../lib/browserTransport';

// Bounded, in-memory only: no recipe images or bearer tokens enter AsyncStorage.
const cache = new Map<string, string>();
const pending = new Map<string, Promise<string>>();
let cachedCharacters = 0;
let generation = 0;
let running = 0;
const waiting: Array<() => void> = [];
export function clearAuthenticatedImageCache() { generation++; cache.clear(); pending.clear(); cachedCharacters = 0; }

async function cachedAsset(uri: string, token: string): Promise<string> {
  const key = `${token}\n${uri}`;
  const hit = cache.get(key); if (hit) return hit;
  const existing = pending.get(key); if (existing) return existing;
  const session = generation;
  const work = (async () => {
    if (running >= 4) await new Promise<void>(resolve => waiting.push(resolve));
    running++;
    try {
      if (session !== generation) throw new Error('Session changed');
      const value = await authenticatedAsset(uri, token);
      if (session !== generation) throw new Error('Session changed');
      cache.set(key, value); cachedCharacters += value.length;
      while (cachedCharacters > 16 * 1024 * 1024 || cache.size > 48) {
        const oldest = cache.keys().next().value;
        if (!oldest) break;
        cachedCharacters -= cache.get(oldest)!.length; cache.delete(oldest);
      }
      return value;
    } finally { running--; waiting.shift()?.(); if (session === generation) pending.delete(key); }
  })();
  pending.set(key, work);
  return work;
}

export function useAuthenticatedImage(uri: string | undefined, token: string): (ImageURISource & {uri: string}) | undefined {
  const [storedHeaders, setProxyHeaders] = useState<Record<string, string>>();
  const proxyHeaders = peekProxyHeaderRecord() ?? storedHeaders;
  const [resolved, setResolved] = useState<{uri: string; token: string; value: string}>();
  const bridge = !!uri && usesBrowserTransport(uri);
  // Native image loaders do not always carry proxy credentials reliably.
  // Use the same authenticated transport as the API for protected media.
  const needsAsset = bridge || (proxyHeaders !== undefined && Object.keys(proxyHeaders).length > 0);
  useEffect(() => {
    let active = true;
    if (uri && !bridge && !peekProxyHeaderRecord()) getProxyHeaderRecord().then(headers => { if (active) setProxyHeaders(headers); });
    return () => { active = false; };
  }, [uri, token, bridge]);
  useEffect(() => {
    if (!uri || !needsAsset || cache.has(`${token}\n${uri}`)) return;
    let active = true;
    cachedAsset(uri, token).then(value => { if (active) setResolved({uri, token, value}); }).catch(() => {
      // The existing recipe placeholder remains visible; never display an
      // HTML Cloudflare login response as if it were a recipe photograph.
    });
    return () => { active = false; };
  }, [uri, token, needsAsset]);
  if (!uri) return undefined;
  if (!needsAsset) return proxyHeaders ? {uri, headers: {Authorization: `Bearer ${token}`}} : undefined;
  const value = resolved?.uri === uri && resolved.token === token ? resolved.value : cache.get(`${token}\n${uri}`);
  return value ? {uri: value} : undefined;
}
