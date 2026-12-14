import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import {
  api, getServerUrl, getToken, saveServerUrl, saveToken, saveProxyHeaders, clearCredentials, getAuthTokenKind, saveAuthTokenKind, type ProxyHeader, type AuthTokenKind,
} from '../lib/mealieApi';
import { AuthSessionCoordinator } from '../lib/authSessionCoordinator';
import { registerSessionExpiredHandler } from '../lib/sessionEvents';
import { clearAuthenticatedImageCache } from '../hooks/useAuthenticatedImage';
import { clearSessionCache } from '../lib/sessionCache';
import { restoreBrowserTransport, clearBrowserTransport, getBrowserServer } from '../lib/browserTransport';
import { clearRecipeFilterOptionsCache } from '../hooks/useRecipeFilterOptions';
import type { UserProfile } from '../types';
import { revokeOtherPushKeys } from '../lib/push/client';
import { sessionTokenNeedsRefresh } from '../lib/sessionTokenExpiry';

// Refresh well before typical JWT expiry so the user is never forced to a
// surprise re-login mid-session. /api/auth/refresh only works on a token
// that's still valid, so this must run proactively, not on 401.
const REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000;

interface AuthContextType {
  user: UserProfile | null;
  serverUrl: string;
  token: string;
  loading: boolean;
  signIn: (serverUrl: string, token: string, user: UserProfile, proxyHeaders?: ProxyHeader[], tokenKind?: AuthTokenKind) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<UserProfile | undefined>;
}

export const AuthContext = createContext<AuthContextType>({
  user: null,
  serverUrl: '',
  token: '',
  loading: true,
  signIn: async () => {},
  logout: async () => {},
  refreshProfile: async () => undefined,
});

export function useAuth() {
  return useContext(AuthContext);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [serverUrl, setServerUrl] = useState('');
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const signedInRef = useRef(false);
  const tokenRef = useRef('');
  const tokenKindRef = useRef<AuthTokenKind>('session');
  const session = useRef(new AuthSessionCoordinator());

  useEffect(() => {
    registerSessionExpiredHandler(expiredToken => {
      if (expiredToken !== tokenRef.current) return;
      session.current.begin();
      signedInRef.current = false;
      setUser(null);
      clearRecipeFilterOptionsCache();
      clearAuthenticatedImageCache(); clearSessionCache();
      // Keep saved credentials and Access cookies for explicit reconnection.
    });
    return () => registerSessionExpiredHandler(null);
  }, []);

  const checkSession = useCallback(async () => {
    const revision = session.current.current();
    try {
      const tokenKind = await getAuthTokenKind();
      tokenKindRef.current = tokenKind;
      if (tokenKind === 'api-token') {
        // API authentication is independent from an old Access browser cookie.
        if (getBrowserServer()) await clearBrowserTransport();
      } else await restoreBrowserTransport();
      const [url, tok] = await Promise.all([getServerUrl(), getToken()]);
      if (!url || !tok) return;
      setServerUrl(url);
      setToken(tok);
      tokenRef.current = tok;
      const profile = await api.getSelf();
      if (!session.current.isCurrent(revision)) return;
      setUser(profile);
      signedInRef.current = true;
    } catch {
      // Offline, Access expiry and server errors are not a logout request.
      // Keep credentials so reconnecting does not destroy the saved session.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { checkSession(); }, [checkSession]);

  const silentRefresh = useCallback(async () => {
    // /auth/refresh issues a short-lived session JWT even when called with a
    // long-lived API credential. Never replace the user's API token with it.
    if (!signedInRef.current || tokenKindRef.current === 'api-token') return;
    if (!sessionTokenNeedsRefresh(tokenRef.current, Date.now())) return;
    const revision = session.current.current();
    const originalToken = tokenRef.current;
    try {
      const { access_token } = await api.refreshToken();
      if (!signedInRef.current || tokenRef.current !== originalToken) return;
      const committed = await session.current.write(revision, () => saveToken(access_token));
      if (committed && signedInRef.current && tokenRef.current === originalToken) {
        setToken(access_token);
        tokenRef.current = access_token;
      }
    } catch {
      // Non-fatal — the existing token may still be valid, or the user will
      // be prompted to re-login next time a request actually fails with 401.
    }
  }, []);

  useEffect(() => {
    const interval = setInterval(silentRefresh, REFRESH_INTERVAL_MS);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') silentRefresh();
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [silentRefresh]);

  const signIn = useCallback(async (url: string, tok: string, profile: UserProfile, proxyHeaders: ProxyHeader[] = [], tokenKind: AuthTokenKind = 'session') => {
    const revision = session.current.begin();
    const committed = await session.current.write(revision, async () => {
      const browserServer = getBrowserServer();
      if (browserServer && (tokenKind === 'api-token' || browserServer !== url.replace(/\/+$/, ''))) await clearBrowserTransport();
      await Promise.all([saveServerUrl(url), saveToken(tok), saveProxyHeaders(proxyHeaders), saveAuthTokenKind(tokenKind)]);
    });
    if (!committed) return;
    setServerUrl(url.replace(/\/$/, ''));
    setToken(tok);
    tokenRef.current = tok;
    tokenKindRef.current = tokenKind;
    setUser(profile);
    signedInRef.current = true;
  }, []);

  const logout = useCallback(async () => {
    const previousToken = tokenRef.current;
    const revision = session.current.begin();
    signedInRef.current = false;
    tokenRef.current = '';
    setUser(null);
    clearRecipeFilterOptionsCache();
    clearAuthenticatedImageCache(); clearSessionCache();
    const committed = await session.current.write(revision, async () => {
      // Stop this phone receiving the household's notifications after sign-out.
      await revokeOtherPushKeys({
        serverUrl, token: previousToken, isCurrent: () => session.current.isCurrent(revision),
      }).catch(() => {});
      await clearBrowserTransport();
      await clearCredentials();
    });
    if (committed) { setServerUrl(''); setToken(''); }
  }, [serverUrl]);

  const profileRead = useRef(0);
  const refreshProfile = useCallback(async () => {
    const revision = session.current.current();
    const read = ++profileRead.current;
    const profile = await api.getSelf();
    if (read === profileRead.current && session.current.isCurrent(revision) && signedInRef.current) {
      // An unchanged profile keeps its object: a new one would make every user-scoped reader
      // (favorites first) read again on each visit to Settings.
      setUser(previous => previous?.id !== profile.id || JSON.stringify(previous) === JSON.stringify(profile) ? previous : profile);
      return profile;
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, serverUrl, token, loading, signIn, logout, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
}
