import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_CATALOGUE_ORIGIN, fetchCatalogue, parsePublishedCatalogue } from '../lib/catalogue/client';
import { catalogueOrigin } from '../../shared/catalogue-contract/origin';
import { entriesFor, loadCatalogueSource, saveCatalogueSource, sourceOrigin, type CatalogueSource } from '../lib/catalogue/source';
import { resolveCatalogueEntry, type CatalogueEntry, type CatalogueManifest } from '../../shared/catalogue-contract/contract';

const publicOrigin = catalogueOrigin(process.env.EXPO_PUBLIC_CATALOGUE_URL ?? DEFAULT_CATALOGUE_ORIGIN, __DEV__);
export const CatalogueContext = createContext<{ origin: string | null; entries: readonly CatalogueEntry[]; status: 'loading' | 'ready' | 'unavailable'; refresh: () => Promise<void>; source: CatalogueSource; setSource: (source: CatalogueSource) => Promise<void> }>({ origin: null, entries: [], status: 'unavailable', refresh: async () => {}, source: { kind: 'public' }, setSource: async () => {} });

export function CatalogueProvider({ children }: { children: ReactNode }) {
  // The stored source decides the origin; until it is read there is no origin, so nothing is contributed to the wrong CMS.
  const [storedSource, setStoredSource] = useState<CatalogueSource | null>(null);
  const [loaded, setLoaded] = useState<{ origin: string; manifest: CatalogueManifest } | null>(null);
  const [checking, setChecking] = useState(true);
  const refreshRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    let stopped = false;
    void loadCatalogueSource(AsyncStorage, __DEV__).then(next => { if (!stopped) setStoredSource(current => current ?? next); });
    return () => { stopped = true; };
  }, []);
  const origin = storedSource ? sourceOrigin(storedSource, publicOrigin) : null;
  useEffect(() => {
    if (!origin) return;
    const endpoint = origin;
    const key = `catalogue:v1:${endpoint}`;
    let stopped = false;
    let current: CatalogueManifest | null = null;
    let active: AbortController | null = null;
    let inFlight: Promise<void> | null = null;
    let lastAttempt = 0;
    let initialized = false;
    setChecking(true);
    async function refresh(force = false) {
      if (stopped) return;
      if (inFlight) {
        try { await inFlight; } catch (error) { if (force) throw error; }
        return;
      }
      if (!force && Date.now() - lastAttempt < 300_000) return;
      lastAttempt = Date.now();
      if (!current) setChecking(true);
      const controller = new AbortController();
      active = controller;
      const timeout = setTimeout(() => controller.abort(), 15_000);
      inFlight = (async () => {
        const next = await fetchCatalogue(endpoint, current, controller.signal);
        if (stopped || !next || next === current) return;
        current = next;
        setLoaded({ origin: endpoint, manifest: next });
        await AsyncStorage.setItem(key, JSON.stringify(next));
      })();
      try {
        await inFlight;
      } catch (error) {
        // A catalogue outage must preserve the last validated edition and bundled images.
        if (force) throw error;
      } finally { clearTimeout(timeout); active = null; inFlight = null; if (!stopped) setChecking(false); }
    }
    refreshRef.current = () => refresh(true);
    async function start() {
      try {
        const saved = await AsyncStorage.getItem(key);
        if (saved && saved.length <= 8_000_000) current = parsePublishedCatalogue(JSON.parse(saved));
      } catch {
        // Invalid persisted data is replaced only after a valid public response.
      }
      if (stopped) return;
      setLoaded(current ? { origin: endpoint, manifest: current } : null);
      initialized = true;
      await refresh();
    }
    void start();
    const subscription = AppState.addEventListener('change', state => { if (initialized && state === 'active') void refresh(); });
    return () => { stopped = true; active?.abort(); subscription.remove(); refreshRef.current = async () => {}; };
  }, [origin]);
  const entries = useMemo(() => entriesFor(origin, loaded && { origin: loaded.origin, entries: loaded.manifest.entries }), [origin, loaded]);
  const hasManifest = Boolean(origin && loaded?.origin === origin);
  const setSource = useCallback(async (next: CatalogueSource) => {
    await saveCatalogueSource(AsyncStorage, next);
    setStoredSource(next);
  }, []);
  const status = !storedSource ? 'loading' as const : hasManifest ? 'ready' as const : origin && checking ? 'loading' as const : 'unavailable' as const;
  const value = useMemo(() => ({ origin, entries, status, refresh: () => refreshRef.current(), source: storedSource ?? { kind: 'public' as const }, setSource }), [origin, entries, status, storedSource, setSource]);
  return <CatalogueContext.Provider value={value}>{children}</CatalogueContext.Provider>;
}

export function useCatalogue() { return useContext(CatalogueContext); }
export function useCatalogueImage(kind: CatalogueEntry['kind'], name?: string): string | undefined {
  const { origin: endpoint, entries } = useCatalogue();
  const entry = useMemo(() => name ? resolveCatalogueEntry(entries, kind, name) : undefined, [entries, kind, name]);
  return endpoint && entry?.image ? `${endpoint}/media/${entry.image.hash}.png` : undefined;
}
