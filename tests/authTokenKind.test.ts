import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { AuthSessionCoordinator } from '../src/lib/authSessionCoordinator';
import type { AuthTokenKind, ProxyHeader } from '../src/lib/mealieApi';
import type { UserProfile } from '../src/types';

const source = readFileSync('src/context/AuthContext.tsx', 'utf8').replace(/\r\n/g, '\n');
const profile: UserProfile = { id: 'synthetic-user', username: 'test', fullName: '', email: '', group: 'group', groupSlug: '', household: 'household', admin: false };

function harness(kind: AuthTokenKind, browser = 'https://synthetic.example') {
  const writes: string[] = [];
  let storedKind: AuthTokenKind = kind;
  let storedToken = 'synthetic-api-token';
  let refreshes = 0, browserClears = 0;
  const context = {
    useCallback: <T>(callback: T) => callback,
    signedInRef: { current: true }, tokenRef: { current: storedToken }, tokenKindRef: { current: kind },
    session: { current: new AuthSessionCoordinator() },
    getBrowserServer: () => browser, sessionTokenNeedsRefresh: () => true,
    clearBrowserTransport: async () => { browser = ''; browserClears++; },
    restoreBrowserTransport: async () => { writes.push('restore-browser'); },
    getAuthTokenKind: async () => storedKind, saveAuthTokenKind: async (value: AuthTokenKind) => { storedKind = value; },
    getServerUrl: async () => 'https://synthetic.example', getToken: async () => storedToken,
    saveServerUrl: async (_value: string) => {}, saveProxyHeaders: async (_value: ProxyHeader[]) => {},
    saveToken: async (value: string) => { storedToken = value; writes.push('save-token'); },
    setServerUrl: (_value: string) => {}, setUser: (_value: UserProfile) => {},
    setJustSignedIn: (_value: boolean) => {}, setLoading: (_value: boolean) => {}, setToken: (_value: string) => {},
    api: { refreshToken: async () => { refreshes++; return { access_token: 'synthetic-short-session' }; }, getSelf: async () => profile },
    refresh: async () => {}, restore: async () => {}, signIn: async (_url: string, _token: string, _profile: UserProfile, _headers: ProxyHeader[], _kind: AuthTokenKind) => {},
  };
  const callbacks = [
    source.slice(source.indexOf('  const silentRefresh ='), source.indexOf('\n  useEffect(() => {\n    const interval')),
    source.slice(source.indexOf('  const checkSession ='), source.indexOf('\n  useEffect(() => { checkSession')),
    source.slice(source.indexOf('  const signIn ='), source.indexOf('\n  const logout =')),
  ].join('\n');
  vm.runInNewContext(ts.transpileModule(callbacks + '\nglobalThis.refresh = silentRefresh; globalThis.restore = checkSession; globalThis.signIn = signIn;', {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText, context);
  return { context, writes, stats: () => ({ refreshes, browserClears, storedKind, storedToken }) };
}

test('API tokens are never traded for short-lived session JWTs on foreground or periodic refresh', async () => {
  const h = harness('api-token');
  await h.context.refresh(); await h.context.refresh();
  assert.equal(h.stats().refreshes, 0);
  assert.equal(h.stats().storedToken, 'synthetic-api-token');
  assert.equal(h.writes.length, 0);
});
test('ordinary login sessions keep their existing silent renewal', async () => {
  const h = harness('session'); await h.context.refresh();
  assert.equal(h.stats().refreshes, 1);
  assert.equal(h.stats().storedToken, 'synthetic-short-session');
});
test('cold API-token restore avoids stale browser activation and keeps the API credential', async () => {
  const h = harness('api-token'); await h.context.restore(); await h.context.refresh();
  assert.equal(h.stats().browserClears, 1);
  assert.ok(!h.writes.includes('restore-browser'));
  assert.equal(h.stats().refreshes, 0);
});
test('switching from browser to API token at the same origin detaches browser only at committed sign-in', async () => {
  const h = harness('session');
  await h.context.signIn('https://synthetic.example', 'synthetic-personal-token', profile, [], 'api-token');
  await h.context.refresh();
  assert.equal(h.stats().browserClears, 1);
  assert.equal(h.stats().storedKind, 'api-token');
  assert.equal(h.stats().storedToken, 'synthetic-personal-token');
  assert.equal(h.stats().refreshes, 0);
});
