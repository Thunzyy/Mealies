import i18n from '../i18n';
import { MealSlotOccupiedError, writeAvailableMealSlot } from './mealPlanSlots';
import { withMealPlanChange } from './mealPlanChanges';
import 'react-native-url-polyfill/auto';
import { z } from 'zod';
import { prepareRecipeRemoval, reportMealieWrite, type ActivityHint } from './push/activity';
import { sessionRecipeReads } from './recipeReads';
import { isRecipeListWrite, markRecipesChanged } from './recipeChanges';
import * as schemas from './mealieSchemas';
import { NativeMultipart } from './nativeMultipart';
import { profileUpdate, type PersonalChanges } from './profileSettings';
import { fetch as expoFetch } from 'expo/fetch';
import { notifySessionExpired } from './sessionEvents';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { mealieFetch, usesBrowserTransport, browserRequest } from './browserTransport';
import { PROXY_HEADERS_KEY, forgetProxyHeaderRecord } from './proxySessionHeaders';
import { cachedRead } from './cachedRead';
import type { UserProfile, RecipeSummary, Recipe, RecipeIngredient, RecipeFood, RecipeUnit, CreateMealPlanEntry, MealPlanEntry, ShoppingListItem, Cookbook, CookbookInput, CreateFoodInput, CreateUnitInput, CreateClassificationInput, ShoppingListWithItems } from '../types';
import { recordShoppingAdditions, ShoppingAttributionError, type ShoppingActor } from './shoppingCollaboration';
import { householdMemberInputSchema, HouseholdMemberError, type HouseholdMemberInput } from './householdMembers';
import { ingredientsWithoutQuantities } from './shoppingRecipeIngredients';

const SERVER_URL_KEY = 'mealie_go.server_url';
const TOKEN_KEY = 'mealie_go.auth_token';
const TOKEN_KIND_KEY = 'mealie_go.auth_token_kind';
export type AuthTokenKind = 'session' | 'api-token';
export const SAVED_ACCOUNTS_KEY = 'mealie_go.saved_accounts';
const SAVED_PROXY_HEADERS_KEY = 'mealie_go.saved_proxy_headers';

export interface SavedAccount {
  serverUrl: string;
  username: string;
  password: string;
}

// Custom headers some self-hosted setups require just to reach Mealie at all —
// e.g. a reverse proxy in front of the server gating access with an API key
// header, or Cloudflare Access's CF-Access-Client-Id/Secret pair. Header
// *values* can be secrets (an Access service token, a shared API key), so
// both the active-session copy and the per-server "remembered" copy live in
// expo-secure-store, same reasoning as SavedAccount passwords above.
export interface ProxyHeader {
  name: string;
  value: string;
}

interface ShoppingRecipePayload { recipeId: string; recipeIncrementQuantity: number; recipeIngredients?: RecipeIngredient[] }

interface ProxyRequestHeaders { [name: string]: string }

function headersToRecord(headers: ProxyHeader[]) {
  const record: Record<string, string> = {};
  for (const h of headers) {
    // Trim the value too, not just the name -- a pasted API key/token with
    // invisible leading/trailing whitespace (very easy to pick up copying
    // from a web page, terminal, or password manager) would otherwise be
    // sent byte-for-byte wrong, and most reverse proxies do an exact-match
    // check on header values, so a single stray space silently breaks it.
    if (h.name.trim()) record[h.name.trim()] = h.value.trim();
  }
  return record;
}

// Active for the current signed-in session — read fresh on every request,
// independent of the "remember" toggle below (mirrors how the auth token
// itself always persists across app restarts regardless of that toggle).
export async function getProxyHeaders(): Promise<ProxyHeader[]> {
  const raw = await SecureStore.getItemAsync(PROXY_HEADERS_KEY);
  return raw ? schemas.parseJson(raw, z.array(schemas.proxyHeaderSchema), 'En-têtes enregistrés') : [];
}

export async function saveProxyHeaders(headers: ProxyHeader[]): Promise<void> {
  forgetCredentials();
  try {
    if (headers.length === 0) await SecureStore.deleteItemAsync(PROXY_HEADERS_KEY);
    else await SecureStore.setItemAsync(PROXY_HEADERS_KEY, JSON.stringify(headers));
  } finally { forgetCredentials(); }
}

async function getSavedProxyHeadersMap(): Promise<Record<string, ProxyHeader[]>> {
  const raw = await SecureStore.getItemAsync(SAVED_PROXY_HEADERS_KEY);
  return raw ? schemas.parseJson(raw, schemas.savedHeadersSchema, 'En-têtes enregistrés') : {};
}

// Per-server remembered headers, offered back next time that server URL is
// picked from the Connect screen's dropdown — same "remember or not" choice
// as saved account passwords, just keyed by server instead of by account.
export async function getSavedProxyHeadersForServer(serverUrl: string): Promise<ProxyHeader[]> {
  const map = await getSavedProxyHeadersMap();
  return map[serverUrl] ?? [];
}

export async function saveProxyHeadersForServer(serverUrl: string, headers: ProxyHeader[]): Promise<void> {
  const map = await getSavedProxyHeadersMap();
  if (headers.length === 0) {
    delete map[serverUrl];
  } else {
    map[serverUrl] = headers;
  }
  await SecureStore.setItemAsync(SAVED_PROXY_HEADERS_KEY, JSON.stringify(map));
}

export async function removeSavedProxyHeadersForServer(serverUrl: string): Promise<void> {
  const map = await getSavedProxyHeadersMap();
  if (!(serverUrl in map)) return;
  delete map[serverUrl];
  await SecureStore.setItemAsync(SAVED_PROXY_HEADERS_KEY, JSON.stringify(map));
}

// Saved accounts include plaintext passwords (so the login form can
// autofill them), so this list lives in expo-secure-store (Android
// Keystore-encrypted, and excluded from Android's app-data backups) —
// NOT AsyncStorage, which is neither encrypted nor backup-excluded.
export async function getSavedAccounts(): Promise<SavedAccount[]> {
  const raw = await SecureStore.getItemAsync(SAVED_ACCOUNTS_KEY);
  if (raw) return schemas.parseJson(raw, z.array(schemas.savedAccountSchema), 'Comptes enregistrés');

  // One-time migration for installs that saved this list before the fix
  // above: move it out of plaintext AsyncStorage and wipe the old copy.
  const legacy = await AsyncStorage.getItem(SAVED_ACCOUNTS_KEY);
  if (!legacy) return [];
  const accounts = schemas.parseJson(legacy, z.array(schemas.savedAccountSchema), 'Comptes enregistrés');
  await SecureStore.setItemAsync(SAVED_ACCOUNTS_KEY, JSON.stringify(accounts));
  await AsyncStorage.removeItem(SAVED_ACCOUNTS_KEY);
  return accounts;
}

export async function saveAccount(account: SavedAccount): Promise<void> {
  const accounts = await getSavedAccounts();
  const filtered = accounts.filter(
    a => !(a.serverUrl === account.serverUrl && a.username === account.username)
  );
  filtered.unshift(account);
  await SecureStore.setItemAsync(SAVED_ACCOUNTS_KEY, JSON.stringify(filtered));
}

export async function getServerUrl(): Promise<string> {
  return (await AsyncStorage.getItem(SERVER_URL_KEY)) ?? '';
}

export async function saveServerUrl(url: string): Promise<void> {
  forgetCredentials();
  try { await AsyncStorage.setItem(SERVER_URL_KEY, url.replace(/\/$/, '')); } finally { forgetCredentials(); }
}

export async function getToken(): Promise<string> {
  return (await SecureStore.getItemAsync(TOKEN_KEY)) ?? '';
}

export async function saveToken(token: string): Promise<void> {
  forgetCredentials();
  try { await SecureStore.setItemAsync(TOKEN_KEY, token); } finally { forgetCredentials(); }
}

export async function getAuthTokenKind(): Promise<AuthTokenKind> {
  return await SecureStore.getItemAsync(TOKEN_KIND_KEY) === 'api-token' ? 'api-token' : 'session';
}

export async function saveAuthTokenKind(kind: AuthTokenKind): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KIND_KEY, kind);
}

export async function clearCredentials(): Promise<void> {
  forgetCredentials();
  try {
    await AsyncStorage.removeItem(SERVER_URL_KEY);
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    await SecureStore.deleteItemAsync(TOKEN_KIND_KEY);
    // Session-only — the per-server "remembered" copy (if any) intentionally
    // survives logout, same as saved accounts do.
    await SecureStore.deleteItemAsync(PROXY_HEADERS_KEY);
  } finally { forgetCredentials(); }
}

// Every request needs the server, token and proxy headers. They change only through the
// save/clear functions above, which forget this copy before and after writing.
const requestCredentials = cachedRead(() => Promise.all([getServerUrl(), getToken(), getProxyHeaders()]));

function forgetCredentials() {
  requestCredentials.forget();
  recipeReads.clear();
  forgetProxyHeaderRecord();
}

// A 405 is not proof that a request was never processed. Do not retry a
// mutation or change transport security automatically; let the caller report it.
export class MealieHttpError extends Error {
  constructor(public readonly status: number, responseText: string) {
    super(`${status}: ${responseText}`);
    this.name = 'MealieHttpError';
  }
}

export interface ShoppingRequestScope {
  serverUrl: string;
  token: string;
  isCurrent: () => boolean;
}

// Every confirmed answer goes through here: recipe writes mark the recipe lists as stale.
function reportWrite(...args: Parameters<typeof reportMealieWrite>) {
  if (isRecipeListWrite(args[1], args[2])) {
    markRecipesChanged();
    recipeReads.clear();
  }
  reportMealieWrite(...args);
}

async function requestResponse(path: string, options: RequestInit = {}, scope?: ShoppingRequestScope) {
  const [serverUrl, token, proxyHeaders] = await requestCredentials.get();
  if (scope && (!scope.isCurrent() || scope.serverUrl.replace(/\/+$/, '') !== serverUrl.replace(/\/+$/, '') || scope.token !== token)) {
    throw new Error('Session changed');
  }
  const headers = new Headers(headersToRecord(proxyHeaders));
  headers.set('Content-Type', 'application/json');
  headers.set('Authorization', `Bearer ${token}`);
  new Headers(options.headers).forEach((value, name) => headers.set(name, value));
  const res = await mealieFetch(`${serverUrl}${path}`, { ...options, headers });
  if (res.status === 401) { notifySessionExpired(token); throw new Error('UNAUTHORIZED'); }
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new MealieHttpError(res.status, text);
  }
  return { response: res, serverUrl, token };
}

export async function request<T>(schema: z.ZodType<T>, path: string, options: RequestInit = {}, scope?: ShoppingRequestScope,
  activity?: ActivityHint): Promise<T> {
  const { response, serverUrl, token } = await requestResponse(path, options, scope);
  const value = schemas.parseJson(await response.text(), schema);
  reportWrite({ serverUrl, token }, path, options.method, value, activity);
  return value;
}

// Delete/favorite endpoints may return an empty 204 or an unused JSON value.
// A 200 from a proxy login/challenge is not proof of a successful mutation.
// Preserve JSON validation even though callers do not consume the value.
export async function requestVoid(path: string, options: RequestInit, scope?: ShoppingRequestScope, activity?: ActivityHint): Promise<void> {
  const { response, serverUrl, token } = await requestResponse(path, options, scope);
  const value = response.status === 204 ? undefined : schemas.parseJson(await response.text(), z.json());
  reportWrite({ serverUrl, token }, path, options.method, value, activity);
}

// Multipart uploads must NOT set a Content-Type header — fetch derives the
// multipart/form-data boundary itself from the FormData body.
// URL import over Mealie's streaming route (v3.13.0+). The plain /create/url
// route sends nothing back until the whole import is finished, and a video
// URL (Instagram/TikTok/YouTube) makes the server download the audio,
// transcribe it and run an LLM over the transcript first — easily longer than
// the 100s a reverse proxy like Cloudflare waits for a response, which then
// fails the request with a 524 even though Mealie is still working. The
// stream route answers immediately and emits Server-Sent Events as it goes
// (`progress` {message}, then `done` {slug} or `error` {message}); it's what
// Mealie's own web UI uses.
//
// Expo fetch supports streaming and redirect:error on Android/iOS. RN's
// legacy XMLHttpRequest silently follows redirects, so it must not carry
// credentials through a proxy login redirect.
async function streamRecipeImport(
  serverUrl: string,
  headers: Record<string, string>,
  body: string,
  onProgress?: (message: string) => void,
): Promise<{ slug: string } | { unsupported: true }> {
  let slug: string | undefined;
  let failure: string | undefined;
  const handleBlock = (block: string) => {
    const event = /^event:\s*(.+)$/m.exec(block)?.[1]?.trim();
    const text = block.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
    if (!text) return;
    const data = schemas.parseJson(text, schemas.importEventSchema, 'Progression de l’import');
    if (event === 'progress' && data.message) onProgress?.(data.message);
    if (event === 'done' && data.slug) slug = data.slug;
    if (event === 'error') failure = data.message || 'Import échoué.';
  };
  const checkStatus = (status: number) => {
    if (status === 401) { notifySessionExpired(headers.Authorization?.replace(/^Bearer /, '') || ''); throw new Error('UNAUTHORIZED'); }
    if (status === 404 || status === 405) return false;
    if (status < 200 || status >= 300) throw new Error(`Import impossible (${status}).`);
    return true;
  };
  const url = `${serverUrl}/api/recipes/create/url/stream`;
  if (usesBrowserTransport(url)) {
    const result = await browserRequest(url, {method: 'POST', headers, body}, 'sse', handleBlock);
    if (!checkStatus(result.status)) return {unsupported: true};
    // Catch a final event without its terminating blank line. Complete events
    // were already handled in progress, so avoid repeating their UI messages.
    if (!slug && !failure) result.body.replace(/\r\n/g, '\n').split('\n\n').forEach(handleBlock);
  } else {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10 * 60_000);
    try {
      const response = await expoFetch(url, {method: 'POST', headers, body, redirect: 'error', signal: controller.signal});
      if (!checkStatus(response.status)) return {unsupported: true};
      const reader = response.body?.getReader();
      if (!reader) (await response.text()).replace(/\r\n/g, '\n').split('\n\n').forEach(handleBlock);
      else {
        const decoder = new TextDecoder(); let pending = '';
        while (true) {
          const chunk = await reader.read(); if (chunk.done) break;
          pending += decoder.decode(chunk.value, {stream: true});
          const blocks = pending.replace(/\r\n/g, '\n').split('\n\n'); pending = blocks.pop() || '';
          blocks.forEach(handleBlock);
        }
        pending += decoder.decode(); if (pending) handleBlock(pending);
      }
    } finally { clearTimeout(timeout); }
  }
  if (failure) throw new Error(failure);
  if (slug) return {slug};
  throw new Error('Le serveur a fermé le flux sans résultat.');
}

async function requestMultipart<T>(schema: z.ZodType<T>, path: string, method: string, form: NativeMultipart, scope?: ShoppingRequestScope): Promise<T> {
  const [serverUrl, token, proxyHeaders] = await requestCredentials.get();
  if (scope && (!scope.isCurrent() || scope.serverUrl !== serverUrl || scope.token !== token)) throw new Error('Session changed');
  const headers = { ...headersToRecord(proxyHeaders), Authorization: `Bearer ${token}` };
  const doFetch = (base: string) => mealieFetch(`${base}${path}`, { method, headers, body: form, isCurrent: scope?.isCurrent });

  const res = await doFetch(serverUrl);
  if (res.status === 401) { notifySessionExpired(token); throw new Error('UNAUTHORIZED'); }
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`${res.status}: ${text}`);
  }
  const value = schemas.parseJson(await res.text(), schema);
  reportWrite({ serverUrl, token }, path, method, value);
  return value;
}

function extensionFromUri(uri: string): string {
  const match = /\.([a-zA-Z0-9]+)$/.exec(uri.split('?')[0]);
  return (match?.[1] ?? 'jpg').toLowerCase();
}

function mimeTypeForExtension(ext: string): string {
  const known = new Map<string, string>(Object.entries({
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
    webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif',
    pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown',
    csv: 'text/csv', json: 'application/json',
  }));
  return known.get(ext) ?? 'application/octet-stream';
}

// Kept alongside assetIconForExtension so the two lists can't drift — an
// attachment shown with a picture icon is exactly the one that should open in
// the in-app image viewer rather than being handed to an external app.
const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'avif'];

export function isImageFileName(fileName: string): boolean {
  const match = /\.([a-zA-Z0-9]+)$/.exec(fileName.split('?')[0]);
  return !!match && IMAGE_EXTENSIONS.includes(match[1].toLowerCase());
}

function assetIconForExtension(ext: string): string {
  if (ext === 'pdf') return 'mdi-file-pdf-box';
  if (IMAGE_EXTENSIONS.includes(ext)) return 'mdi-file-image';
  if (ext === 'json') return 'mdi-code-json';
  return 'mdi-file';
}

export interface RecipeQueryParams {
  page?: number; perPage?: number; search?: string;
  tags?: string[]; categories?: string[]; tools?: string[]; foods?: string[];
  // Mealie matches ANY listed tag by default; true asks for recipes carrying
  // every listed tag (`requireAllTags` on GET /api/recipes, Mealie v2+).
  requireAllTags?: boolean;
  // Recipes within a single cookbook — combines with the filters above in the
  // same request (confirmed against Mealie's recipe list route).
  cookbook?: string;
  // Sorting. `orderBy` is a column name on Mealie's own RecipeModel, NOT the
  // camelCase name from the JSON response — confirmed against Mealie's schema
  // (`mealie/db/models/recipe/recipe.py` + the `SqlAlchemyBase` mixin) and
  // against the exact values its own web UI sends (`RecipeCardSection.vue`):
  // 'name', 'rating', 'created_at', 'updated_at', 'last_made'. Note
  // `updated_at` is a declared synonym for the real `update_at` column — both
  // resolve, but `updated_at` is what Mealie's own frontend sends, so match it.
  orderBy?: string;
  orderDirection?: 'asc' | 'desc';
  // Where NULLs land when sorting a nullable column (rating, last_made) —
  // 'first' | 'last', per Mealie's `OrderByNullPosition` enum.
  orderByNullPosition?: 'first' | 'last';
}

function buildRecipeQuery(params?: RecipeQueryParams): URLSearchParams {
  const q = new URLSearchParams({
    page: String(params?.page ?? 1),
    perPage: String(params?.perPage ?? 50),
    orderBy: params?.orderBy ?? 'name',
    orderDirection: params?.orderDirection ?? 'asc',
  });
  if (params?.orderByNullPosition) q.set('orderByNullPosition', params.orderByNullPosition);
  if (params?.search) q.set('search', params.search);
  if (params?.cookbook) q.set('cookbook', params.cookbook);
  if (params?.tags?.length) params.tags.forEach(t => q.append('tags', t));
  if (params?.requireAllTags && params.tags?.length) q.set('requireAllTags', 'true');
  if (params?.categories?.length) params.categories.forEach(c => q.append('categories', c));
  if (params?.tools?.length) params.tools.forEach(t => q.append('tools', t));
  // foods must be UUIDs (foods have no slug)
  if (params?.foods?.length) params.foods.forEach(f => q.append('foods', f));
  return q;
}

// Preserve the explicit server scheme. Automatic HTTPS-to-HTTP fallback
// and automatic mutation retries are deliberately forbidden.
export async function login(
  serverUrl: string, username: string, password: string, proxyHeaders: ProxyHeader[] = []
): Promise<{ token: string; serverUrl: string }> {
  const base = serverUrl.replace(/\/$/, '');
  const body = new URLSearchParams({ username, password, remember_me: 'false' });
  const headers = {
    ...headersToRecord(proxyHeaders),
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  const attempt = (b: string) => mealieFetch(`${b}/api/auth/token`, { method: 'POST', headers, body: body.toString() });

  const res = await attempt(base);
  const resolvedBase = base;

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let isJson = true;
    try {
      const parsed = schemas.authErrorSchema.safeParse(JSON.parse(text));
      if (parsed.success) throw new Error(parsed.data.detail);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      isJson = false;
    }

    if (isJson) {
      // Valid JSON but no usable detail -- this is what Mealie's own auth
      // handler returns for a plain wrong username/password (a bare 401
      // with no detail message), so keep the friendly, expected message.
      throw new Error('Invalid username or password');
    }
    // Not JSON at all -- this response didn't come from Mealie's own auth
    // handler, which always returns JSON. Most likely something in front
    // of the server (a reverse proxy, WAF, or load balancer) rejected the
    // request before Mealie ever saw it -- e.g. a missing/wrong proxy
    // header, an IP allowlist, or a block page. Showing "invalid username
    // or password" here would be actively misleading, since the actual
    // credentials were never checked.
    throw new Error(`${res.status}: ${text.slice(0, 300) || res.statusText}`);
  }
  if (!res.headers.get('content-type')?.includes('json')) {
    throw new Error('Le serveur demande une connexion navigateur. Utilisez le bouton Connexion.');
  }
  const data = schemas.parseJson(await res.text(), schemas.tokenSchema, 'Connexion Mealie');
  return { token: data.access_token, serverUrl: resolvedBase };
}

// Validate a candidate session before replacing the active secure credentials.
export async function validateSession(serverUrl: string, token: string, proxyHeaders: ProxyHeader[] = [], transport: 'auto' | 'native' = 'auto'): Promise<UserProfile> {
  // A candidate API token + proxy headers must be checked independently of
  // any previous browser session. Only a successful sign-in switches transport.
  const fetchSession = transport === 'native' ? expoFetch : mealieFetch;
  const response = await fetchSession(`${serverUrl.replace(/\/$/, '')}/api/users/self`, {
    headers: {...headersToRecord(proxyHeaders), Accept: 'application/json', Authorization: `Bearer ${token}`},
    redirect: 'error',
  });
  if (response.status === 401) throw new Error('Session Mealie expirée ou identifiants invalides. Reconnectez-vous.');
  if (!response.ok) throw new Error(`Connexion Mealie impossible (${response.status}).`);
  if (!response.headers.get('content-type')?.includes('json')) throw new Error('Le serveur demande une connexion navigateur. Utilisez le bouton Connexion.');
  return schemas.parseJson(await response.text(), schemas.userSchema);
}

export interface AppInfo {
  version: string;
  enableOidc: boolean;
  oidcProviderName: string;
  allowPasswordLogin: boolean;
}

// Unauthenticated -- used on ConnectScreen before any token exists, so it
// can show password fields, an OIDC login button, or both, matching
// whatever the server actually supports (confirmed against Mealie's own
// /api/app/about route and AppInfo schema). Fails soft (returns null) for
// older/unreachable servers rather than blocking the password-login path
// that already worked before this existed.
export async function getAppInfo(serverUrl: string, proxyHeaders: ProxyHeader[] = []): Promise<AppInfo | null> {
  const base = serverUrl.replace(/\/$/, '');
  try {
    const res = await mealieFetch(`${base}/api/app/about`, { headers: headersToRecord(proxyHeaders) });
    if (!res.ok) return null;
    return schemas.parseJson(await res.text(), schemas.appInfoSchema);
  } catch {
    return null;
  }
}

// Mealie's /api/households/* routes (meal plans, shopping lists, cookbooks
// -- core features this app depends on) were introduced in v2.0.0,
// confirmed by diffing Mealie's own route tree across tags; anything older
// can't support large parts of this app. Returns false (no warning) for
// anything that doesn't parse as a leading x.y version, e.g. a "develop"/
// nightly build string, rather than risking a false alarm on an
// unrecognized format.
const MIN_SUPPORTED_MAJOR_VERSION = 2;

export function isOldMealieVersion(version: string | undefined): boolean {
  if (!version) return false;
  const match = /^v?(\d+)\./.exec(version.trim());
  if (!match) return false;
  return parseInt(match[1], 10) < MIN_SUPPORTED_MAJOR_VERSION;
}

// Mealie's own OIDC flow is designed only for its first-party web app: the
// provider's redirect_uri is fixed to Mealie's own {serverUrl}/login (see
// Mealie's OIDC docs -- custom schemes aren't supported), where its SPA
// detects the ?code=&state= callback and completes the exchange itself.
// Rather than reimplementing that exchange, the app lets the real flow run
// untouched inside a WebView, then confirms the resulting session
// server-side -- see OidcLoginModal.tsx for the detection strategy and why
// it deliberately never reads the session cookie directly (cookie
// mechanics differ across Mealie versions; the earlier cookie-reading
// approach failed in the field).
export const OIDC_LOGIN_PATH = '/api/auth/oauth';

// Media endpoints take the recipe UUID (recipe.id), NOT the slug —
// passing a slug returns a 422 UUID-parse error from the server.
// `version` busts the RN Image cache after a new image is uploaded.
// Mealie stores each recipe photo in three widths (measured: 1200 px / 100 kB original,
// 1024 px / 78 kB "min", 600 px / 51 kB "tiny"), the same files its web app uses for cards.
export type RecipeImageSize = 'original' | 'min' | 'tiny';
const RECIPE_IMAGE_FILES = { original: 'original.webp', min: 'min-original.webp', tiny: 'tiny-original.webp' } satisfies Record<RecipeImageSize, string>;

export function recipeImageUrl(serverUrl: string, recipeId: string, version?: string, size: RecipeImageSize = 'original'): string {
  const base = `${serverUrl}/api/media/recipes/${recipeId}/images/${RECIPE_IMAGE_FILES[size]}`;
  return version ? `${base}?v=${encodeURIComponent(version)}` : base;
}

export function recipeAssetUrl(serverUrl: string, recipeId: string, fileName: string): string {
  return `${serverUrl}/api/media/recipes/${recipeId}/assets/${encodeURIComponent(fileName)}`;
}

const recipeReads = sessionRecipeReads(slug => request(schemas.recipeSchema, `/api/recipes/${slug}`));

async function fetchPersonalRating(recipeId: string) {
  try {
    return await request(z.looseObject({recipeId: z.string(), rating: z.number().nullish(), isFavorite: z.boolean().default(false)}),
      `/api/users/self/ratings/${encodeURIComponent(recipeId)}`);
  } catch (error) {
    // Mealie 3.17 explicitly returns 404 when no user-rating row exists.
    // Authentication, transport, validation and server failures stay visible.
    if (error instanceof MealieHttpError && error.status === 404) return {recipeId, rating: null, isFavorite: false};
    throw error;
  }
}

export const api = {
  profileStatistics: (scope: ShoppingRequestScope) => request(z.object({
    totalRecipes: z.number().int(), totalUsers: z.number().int(), totalCategories: z.number().int(),
    totalTags: z.number().int(), totalTools: z.number().int(),
  }), '/api/households/statistics', {}, scope),
  getFoodCount: (scope: ShoppingRequestScope) => request(z.object({ total: z.number().int().nonnegative() })
    .transform(page => page.total), '/api/foods?perPage=1', {}, scope),
  profileServerInfo: (scope: ShoppingRequestScope) => request(schemas.appInfoSchema, '/api/app/about', {}, scope),
  updateSelf: async (id: string, changes: PersonalChanges, scope: ShoppingRequestScope, opened?: UserProfile) => {
    const fresh = await api.getSelf(scope);
    if (fresh.id !== id) throw new Error('Account changed');
    await requestVoid('/api/users/' + encodeURIComponent(id), {
      method: 'PUT', body: JSON.stringify(profileUpdate(fresh, changes, opened)),
    }, scope);
  },
  changeMyPassword: (currentPassword: string, newPassword: string, scope: ShoppingRequestScope) =>
    requestVoid('/api/users/password', { method: 'PUT', body: JSON.stringify({ currentPassword, newPassword }) }, scope),
  updateProfileImage: (id: string, file: { uri: string; name: string; type: string }, scope: ShoppingRequestScope) => {
    const form = new NativeMultipart();
    form.appendFile('profile', file);
    return requestMultipart(z.json(), '/api/users/' + encodeURIComponent(id) + '/image', 'POST', form, scope);
  },
  createProfileToken: (name: string, scope: ShoppingRequestScope) => request(z.object({ token: z.string().min(1) }),
    '/api/users/api-tokens', { method: 'POST', body: JSON.stringify({ name }) }, scope),
  revokeProfileToken: (id: number, scope: ShoppingRequestScope) =>
    requestVoid('/api/users/api-tokens/' + id, { method: 'DELETE' }, scope),
  inviteGroups: (scope: ShoppingRequestScope) => request(z.object({ items: z.array(z.object({ id: z.string(), name: z.string() })) }),
    '/api/admin/groups?perPage=-1', {}, scope),
  inviteHouseholds: (scope: ShoppingRequestScope) => request(z.object({ items: z.array(z.object({ id: z.string(), groupId: z.string(), name: z.string() })) }),
    '/api/admin/households?perPage=-1', {}, scope),
  createInvitation: (target: { groupId: string; householdId: string } | null, scope: ShoppingRequestScope) =>
    request(z.object({ token: z.string().min(1) }), '/api/households/invitations', {
      method: 'POST', body: JSON.stringify({ ...target, uses: 1 }),
    }, scope),
  emailInvitation: (email: string, token: string, scope: ShoppingRequestScope) =>
    request(z.object({ success: z.boolean() }), '/api/households/invitations/email', {
      method: 'POST', body: JSON.stringify({ email, token }),
    }, scope),
  getSelf: (scope?: ShoppingRequestScope) =>
    request(schemas.userSchema, '/api/users/self', {}, scope),

  createHouseholdMember: async (input: HouseholdMemberInput, scope: ShoppingRequestScope, expectedUser: UserProfile): Promise<UserProfile> => {
    const validated = householdMemberInputSchema.safeParse(input);
    if (!validated.success) throw new HouseholdMemberError('invalid');
    if (!expectedUser.admin) throw new HouseholdMemberError('forbidden');
    if (!scope.isCurrent()) throw new HouseholdMemberError('scope');
    let fresh: UserProfile;
    try { fresh = await api.getSelf(scope); }
    catch { throw new HouseholdMemberError('scope'); }
    if (!fresh.admin) throw new HouseholdMemberError('forbidden');
    if (!scope.isCurrent() || fresh.id !== expectedUser.id || fresh.group !== expectedUser.group || fresh.household !== expectedUser.household
      || (expectedUser.groupId && fresh.groupId !== expectedUser.groupId)
      || (expectedUser.householdId && fresh.householdId !== expectedUser.householdId)
      || !z.uuid().safeParse(fresh.groupId).success || !z.uuid().safeParse(fresh.householdId).success) {
      throw new HouseholdMemberError('scope');
    }
    let members;
    try { members = await api.getHouseholdMembers(scope); }
    catch { throw new HouseholdMemberError('unavailable'); }
    const { username, email } = validated.data;
    if (members.items.some(member => member.username.toLowerCase() === username.toLowerCase() || member.email?.toLowerCase() === email.toLowerCase())) {
      throw new HouseholdMemberError('duplicate');
    }
    if (!scope.isCurrent()) throw new HouseholdMemberError('scope');
    let created;
    try {
      created = await request(schemas.createdHouseholdMemberSchema, '/api/admin/users', {
        method: 'POST', body: JSON.stringify({ ...validated.data,
          group: fresh.group, household: fresh.household, authMethod: 'Mealie',
          admin: false, canInvite: false, canManage: false, canManageHousehold: false, canOrganize: false,
        }),
      }, scope);
    } catch (error) {
      if (error instanceof MealieHttpError && error.status === 409) throw new HouseholdMemberError('duplicate');
      if (error instanceof MealieHttpError && (error.status === 401 || error.status === 403)) throw new HouseholdMemberError('forbidden');
      // A proxy or lost response can follow a committed POST. Never expose raw
      // validation replies here: they may contain the submitted password.
      throw new HouseholdMemberError('unconfirmed');
    }
    if (created.groupId !== fresh.groupId || created.householdId !== fresh.householdId
      || created.username !== username || created.email.toLowerCase() !== email.toLowerCase()) {
      throw new HouseholdMemberError('unconfirmed');
    }
    try {
      const persisted = await api.getHouseholdMembers(scope);
      if (!persisted.items.some(member => member.id === created.id && member.groupId === fresh.groupId
        && member.householdId === fresh.householdId && member.username === username)) throw new HouseholdMemberError('unconfirmed');
    } catch { throw new HouseholdMemberError('unconfirmed'); }
    return created;
  },

  /** Administrator read of another account, whole, so an update can send it back unchanged but for the edited fields. */
  adminGetUser: (userId: string, scope: ShoppingRequestScope) =>
    request(schemas.adminUserSchema, '/api/admin/users/' + encodeURIComponent(z.uuid().parse(userId)), {}, scope),
  adminUpdateUser: (user: z.infer<typeof schemas.adminUserSchema>, scope: ShoppingRequestScope) =>
    request(schemas.adminUserSchema, '/api/admin/users/' + encodeURIComponent(z.uuid().parse(user.id)), {
      method: 'PUT', body: JSON.stringify(user),
    }, scope),
  /** Mealie has no direct "set password" for another account: an administrator issues a reset token and redeems it at once. */
  adminSetPassword: async (email: string, password: string, scope: ShoppingRequestScope) => {
    const { token } = await request(z.object({ token: z.string().min(1) }), '/api/admin/users/password-reset-token', {
      method: 'POST', body: JSON.stringify({ email }),
    }, scope);
    await requestVoid('/api/users/reset-password', {
      method: 'POST', body: JSON.stringify({ token, email, password, passwordConfirm: password }),
    }, scope);
  },

  // Refresh a still-valid JWT for a new one with a fresh expiry.
  // Only works while the current token is still valid — an already-expired
  // token can't be refreshed (the server must decode it to issue a new one).
  refreshToken: (scope?: ShoppingRequestScope) =>
    request(schemas.tokenSchema, '/api/auth/refresh', {}, scope),

  // Favorites & ratings (per-user; distinct from the recipe's own aggregate rating)
  getFavoriteRecipeIds: (userId: string) =>
    request(z.object({ ratings: z.array(schemas.ratingSchema) }), `/api/users/${userId}/favorites`)
      .then(r => new Set(r.ratings.map(x => x.recipeId))),

  addFavorite: (userId: string, slug: string) =>
    requestVoid(`/api/users/${userId}/favorites/${slug}`, { method: 'POST' }),

  removeFavorite: (userId: string, slug: string) =>
    requestVoid(`/api/users/${userId}/favorites/${slug}`, { method: 'DELETE' }),

  peekRating: recipeReads.peekRating,
  getMyRating: (recipeId: string) => recipeReads.rating(recipeId, fetchPersonalRating(recipeId)),

  setMyRating: (userId: string, slug: string, rating: number | null) => {
    if (rating !== null && (!Number.isFinite(rating) || rating < 0 || rating > 5)) {
      throw new Error('La note doit être comprise entre 0 et 5.');
    }
    // UserRatingUpdate is a partial update. Omitting isFavorite preserves it.
    // The 3.17 route ignores null on existing votes; zero removes the rating.
    // A personal vote must never PUT the recipe's aggregate rating/metadata.
    return requestVoid(`/api/users/${encodeURIComponent(userId)}/ratings/${encodeURIComponent(slug)}`, {
      method: 'POST', body: JSON.stringify({rating: rating ?? 0}),
    });
  },

  // Recipe share tokens (public links)
  getShareTokens: (recipeId: string) =>
    request(z.array(schemas.shareSchema), `/api/shared/recipes?recipe_id=${recipeId}`),

  createShareToken: (recipeId: string, expiresAt?: string) =>
    request(schemas.shareSchema, '/api/shared/recipes', {
      method: 'POST',
      body: JSON.stringify({
        recipeId,
        expiresAt: expiresAt ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      }),
    }),

  deleteShareToken: (id: string) =>
    requestVoid(`/api/shared/recipes/${id}`, { method: 'DELETE' }),

  getCookingHistory: (recipeId: string, page = 1) => {
    const id = z.string().uuid().parse(recipeId);
    const query = new URLSearchParams({ queryFilter: `recipe_id = "${id}" AND event_type = "info"`,
      orderBy: 'timestamp', orderDirection: 'desc', page: String(page), perPage: '20' });
    return request(schemas.pageSchema(schemas.timelineEventSchema), `/api/recipes/timeline/events?${query}`);
  },

  /** Cooking events one household member recorded, newest first, across every recipe. */
  getMemberCookingHistory: (userId: string, perPage = 10, scope?: ShoppingRequestScope) => {
    const id = z.uuid().parse(userId);
    const query = new URLSearchParams({ queryFilter: `user_id = "${id}" AND event_type = "info"`,
      orderBy: 'timestamp', orderDirection: 'desc', page: '1', perPage: String(perPage) });
    return request(schemas.pageSchema(schemas.timelineEventSchema), `/api/recipes/timeline/events?${query}`, {}, scope);
  },

  /** Recipes a member added, newest first; `total` counts all of them. */
  getRecipesAddedBy: (userId: string, perPage = 5, scope?: ShoppingRequestScope) => {
    const id = z.uuid().parse(userId);
    const query = new URLSearchParams({ queryFilter: `user_id = "${id}"`, orderBy: 'created_at', orderDirection: 'desc',
      page: '1', perPage: String(perPage) });
    return request(schemas.pageSchema(schemas.recipeSummarySchema), `/api/recipes?${query}`, {}, scope);
  },

  /** Recipe summaries for known IDs, e.g. the recipes named by timeline events. */
  getRecipesById: (recipeIds: string[], scope?: ShoppingRequestScope) => {
    const ids = [...new Set(recipeIds)].map(id => z.uuid().parse(id));
    if (!ids.length) return Promise.resolve([]);
    const query = new URLSearchParams({ queryFilter: `id IN [${ids.map(id => `"${id}"`).join(', ')}]`,
      page: '1', perPage: String(ids.length) });
    return request(schemas.pageSchema(schemas.recipeSummarySchema), `/api/recipes?${query}`, {}, scope).then(page => page.items);
  },

  // Recipes
  getRecipes: (params?: RecipeQueryParams, scope?: ShoppingRequestScope) =>
    recipeReads.index(request(schemas.pageSchema(schemas.recipeSummarySchema), `/api/recipes?${buildRecipeQuery(params)}`, {}, scope), page => page.items),

  getRecipe: recipeReads.read,
  peekRecipe: recipeReads.peek,
  previewRecipe: recipeReads.preview,

  // Current Mealie versions moved this from the old flat "/create-url" path
  // to "/create/url" (grouped alongside the streaming and bulk URL-import
  // variants) -- the old path now gets matched by the /recipes/{slug} route
  // instead (treating "create-url" as a slug), which doesn't support POST,
  // hence a 405 rather than a 404.
  createRecipeFromUrl: async (url: string, options?: { language?: string; onProgress?: (message: string) => void }) => {
    const body = JSON.stringify({ url });
    const [serverUrl, token, proxyHeaders] = await requestCredentials.get();
    const headers: ProxyRequestHeaders = {
      ...headersToRecord(proxyHeaders),
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      Authorization: `Bearer ${token}`,
    };
    if (options?.language) headers['Accept-Language'] = options.language;
    const result = await streamRecipeImport(serverUrl, headers, body, options?.onProgress);
    if ('slug' in result) {
      reportWrite({ serverUrl, token }, '/api/recipes/create/url/stream', 'POST', result.slug);
      return result.slug;
    }
    return request(z.string(), '/api/recipes/create/url', { method: 'POST', body });
  },

  createRecipe: (name: string) =>
    request(z.string(), '/api/recipes', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }, undefined, { screen: 'recipes', name }),

  // The POST already announced creation. Only the editor opened by that POST suppresses its first PUT.
  updateRecipe: (slug: string, data: Partial<Recipe>, options?: { initialSave?: boolean }) =>
    withMealPlanChange(request(schemas.recipeSchema, `/api/recipes/${slug}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }, undefined, options?.initialSave ? false : undefined)),

  deleteRecipe: async (slug: string, name?: string, recipeId?: string) => {
    // Mealie removes the media with the recipe. A preview is published only on confirmed deletion.
    const snapshot = await prepareRecipeRemoval(recipeId);
    return withMealPlanChange(requestVoid('/api/recipes/' + slug, { method: 'DELETE' }, snapshot?.scope,
      { screen: 'recipes', name, photo: snapshot?.photo, avatar: snapshot?.avatar }));
  },

  // Recipe image (multipart) — returns { image: <newVersion> }
  updateRecipeImage: (slug: string, fileUri: string) => {
    const extension = extensionFromUri(fileUri);
    const form = new NativeMultipart();
    form.appendFile('image', {
      uri: fileUri,
      name: `image.${extension}`,
      type: mimeTypeForExtension(extension),
    });
    form.append('extension', extension);
    return withMealPlanChange(requestMultipart(z.object({ image: z.string() }), `/api/recipes/${slug}/image`, 'PUT', form));
  },

  // Recipe attachment (multipart)
  uploadRecipeAsset: (slug: string, fileUri: string, name: string) => {
    const extension = extensionFromUri(fileUri);
    const form = new NativeMultipart();
    form.appendFile('file', {
      uri: fileUri,
      name: `${name}.${extension}`,
      type: mimeTypeForExtension(extension),
    });
    form.append('name', name);
    form.append('icon', assetIconForExtension(extension));
    form.append('extension', extension);
    return requestMultipart(schemas.assetSchema,
      `/api/recipes/${slug}/assets`, 'POST', form
    );
  },

  // Meal plans
  getMealPlans: (startDate?: string, endDate?: string, scope?: ShoppingRequestScope) => {
    const q = new URLSearchParams({ perPage: '-1' });
    if (startDate) q.set('start_date', startDate);
    if (endDate) q.set('end_date', endDate);
    return recipeReads.index(request(schemas.pageSchema(schemas.mealPlanSchema), `/api/households/mealplans?${q}`, {}, scope), page => page.items.map(entry => entry.recipe));
  },

  getTodayMeals: () =>
    request(z.array(schemas.mealPlanSchema), '/api/households/mealplans/today'),

  createMealPlan: (data: CreateMealPlanEntry, scope?: ShoppingRequestScope) => withMealPlanChange(writeAvailableMealSlot(data,
    () => api.getMealPlans(data.date, data.date, scope),
    () => request(schemas.mealPlanSchema, '/api/households/mealplans', {
      method: 'POST',
      body: JSON.stringify(data),
    }, scope), () => new MealSlotOccupiedError(i18n.t('mealPlan.mealOccupied')))),

  replaceMealPlanRecipe: (expected: MealPlanEntry, recipeId: string, scope: ShoppingRequestScope) =>
    api.replaceMealPlanContent(expected, { recipeId }, scope),

  replaceMealPlanContent: async (expected: MealPlanEntry, change: { recipeId: string } | { title: string }, scope: ShoppingRequestScope) => {
    const { items } = await api.getMealPlans(expected.date, expected.date, scope);
    const latest = items.find(entry => entry.id === expected.id);
    const oldRecipeId = expected.recipeId ?? expected.recipe?.id;
    // A free note has no recipe ID. Compare its contents as well before replacing it.
    if (!latest || latest.date !== expected.date
      || (oldRecipeId ? !('recipeId' in change) || oldRecipeId === change.recipeId
        : latest.title !== expected.title || latest.text !== expected.text)
      || latest.entryType !== expected.entryType || latest.householdId !== expected.householdId
      || latest.groupId !== expected.groupId || (latest.recipeId ?? latest.recipe?.id) !== oldRecipeId) {
      throw new Error(i18n.t('recipePlan.planChanged'));
    }
    const { recipe: _recipe, ...payload } = latest;
    // Keep annotations on recipes, but never carry the previous standalone note into its replacement.
    const content = oldRecipeId ? change : { title: '', text: '', ...change };
    return withMealPlanChange(request(schemas.mealPlanSchema, `/api/households/mealplans/${latest.id}`, {
      method: 'PUT', body: JSON.stringify({ ...payload, ...content }),
    }, scope));
  },

  updateMealPlan: (id: number, data: Omit<MealPlanEntry, 'recipe'>) => withMealPlanChange(writeAvailableMealSlot(data,
    () => api.getMealPlans(data.date, data.date),
    () => request(schemas.mealPlanSchema, `/api/households/mealplans/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }), () => new MealSlotOccupiedError(i18n.t('mealPlan.mealOccupied')), id)),

  deleteMealPlan: (id: number, entry?: MealPlanEntry) =>
    withMealPlanChange(requestVoid(`/api/households/mealplans/${id}`, { method: 'DELETE' }, undefined,
      entry && { screen: 'planning', date: entry.date.slice(0, 10), name: entry.recipe?.name || entry.title,
        recipeId: entry.recipe?.id ?? entry.recipeId })),

  // Shopping lists
  getShoppingLists: (scope?: ShoppingRequestScope) =>
    request(schemas.pageSchema(schemas.shoppingListSchema), '/api/households/shopping/lists?perPage=-1', {}, scope),

  getHouseholdMembers: (scope?: ShoppingRequestScope) =>
    request(schemas.pageSchema(schemas.householdMemberSchema), '/api/households/members?perPage=-1', {}, scope),

  getShoppingList: (id: string, scope?: ShoppingRequestScope) =>
    request(schemas.shoppingDetailSchema, `/api/households/shopping/lists/${id}`, {}, scope),

  createShoppingList: (name: string, scope?: ShoppingRequestScope) =>
    request(schemas.shoppingListSchema, '/api/households/shopping/lists', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }, scope),

  deleteShoppingList: (id: string, scope?: ShoppingRequestScope, name?: string) =>
    requestVoid(`/api/households/shopping/lists/${id}`, { method: 'DELETE' }, scope, { screen: 'shopping', name }),

  addShoppingItem: (shoppingListId: string, note: string, quantity?: number, labelId?: string, scope?: ShoppingRequestScope, list?: string) =>
    request(schemas.shoppingCollectionSchema, '/api/households/shopping/items', {
      method: 'POST',
      body: JSON.stringify({
        shoppingListId,
        note,
        isFood: false,
        checked: false,
        quantity: quantity ?? 0,
        labelId,
      }),
    }, scope, { screen: 'shopping', listId: shoppingListId, name: note, list }),

  updateShoppingItem: (itemId: string, data: Partial<ShoppingListItem>, scope?: ShoppingRequestScope) =>
    request(schemas.shoppingCollectionSchema, `/api/households/shopping/items/${itemId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }, scope),

  deleteShoppingItem: (itemId: string, scope?: ShoppingRequestScope, hint?: ActivityHint) =>
    requestVoid(`/api/households/shopping/items/${itemId}`, { method: 'DELETE' }, scope, hint),

  // Cookbooks
  getCookbookHousehold: () =>
    request(z.object({ id: z.string() }), '/api/households/self'),

  getCookbookHouseholds: (scope?: ShoppingRequestScope) =>
    request(schemas.pageSchema(z.object({ id: z.string(), name: z.string() })), '/api/groups/households?perPage=-1', {}, scope),

  getCookbookMembers: (scope?: ShoppingRequestScope) =>
    request(schemas.pageSchema(schemas.householdMemberSchema), '/api/groups/members?perPage=-1', {}, scope),

  orderCookbooks: (books: Cookbook[]) =>
    request(z.array(schemas.cookbookSchema), '/api/households/cookbooks', { method: 'PUT', body: JSON.stringify(books) }),

  getCookbooks: () =>
    request(schemas.pageSchema(schemas.cookbookSchema), '/api/households/cookbooks?perPage=-1'),

  getCookbook: (idOrSlug: string) =>
    request(schemas.cookbookSchema, `/api/households/cookbooks/${encodeURIComponent(idOrSlug)}`),

  createCookbook: (data: CookbookInput) =>
    request(schemas.cookbookSchema, '/api/households/cookbooks', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateCookbook: (id: string, data: CookbookInput) =>
    request(schemas.cookbookSchema, `/api/households/cookbooks/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  deleteCookbook: (id: string, name?: string) =>
    requestVoid(`/api/households/cookbooks/${id}`, { method: 'DELETE' }, undefined, { screen: 'cookbooks', name }),

  // Organizers (tags, categories)
  // perPage -1 means "all of them" to Mealie (it interprets -1 as get_all, with
  // no cap — present since v2.0.0). These populate the filter picker, so a fixed
  // cap here (200 for organizers, 1000 for foods) silently dropped options off
  // the end of the list on a large library, with no way for the user to tell
  // anything was missing.
  getTags: (scope?: ShoppingRequestScope) =>
    request(schemas.pageSchema(schemas.tagSchema), '/api/organizers/tags?perPage=-1', {}, scope),

  getCategories: (scope?: ShoppingRequestScope) =>
    request(schemas.pageSchema(schemas.tagSchema), '/api/organizers/categories?perPage=-1', {}, scope),

  createTag: (data: CreateClassificationInput) =>
    request(schemas.tagSchema, '/api/organizers/tags', { method: 'POST', body: JSON.stringify(data) }),

  createCategory: (data: CreateClassificationInput) =>
    request(schemas.tagSchema, '/api/organizers/categories', { method: 'POST', body: JSON.stringify(data) }),

  getTools: (scope?: ShoppingRequestScope) =>
    request(schemas.pageSchema(schemas.toolSchema), '/api/organizers/tools?perPage=-1', {}, scope),

  getFoods: (search?: string, scope?: ShoppingRequestScope) => {
    const q = new URLSearchParams({ perPage: search ? '50' : '-1', orderBy: 'name', orderDirection: 'asc' });
    if (search) q.set('search', search);
    return request(schemas.pageSchema(schemas.foodSchema), `/api/foods?${q}`, {}, scope);
  },

  createFood: (data: CreateFoodInput) =>
    request(schemas.foodSchema, '/api/foods', { method: 'POST', body: JSON.stringify(data) }),

  updateFood: (id: string, data: RecipeFood) =>
    request(schemas.foodSchema, `/api/foods/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  getUnits: (search?: string) => {
    const q = new URLSearchParams({ perPage: search ? '50' : '-1', orderBy: 'name', orderDirection: 'asc' });
    if (search) q.set('search', search);
    return request(schemas.pageSchema(schemas.unitSchema), `/api/units?${q}`);
  },

  createUnit: (data: CreateUnitInput) =>
    request(schemas.unitSchema, '/api/units', { method: 'POST', body: JSON.stringify(data) }),

  updateUnit: (id: string, data: RecipeUnit) =>
    request(schemas.unitSchema, `/api/units/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  // Turns freeform ingredient text into structured quantity/unit/food guesses
  // with a confidence score per line. "nlp" is Mealie's own bundled parser —
  // unlike AI image/URL features, this needs no external provider configured
  // and works on any self-hosted server out of the box.
  parseIngredients: (ingredients: string[], parser: 'nlp' | 'brute' = 'nlp') =>
    request(z.array(schemas.parsedIngredientSchema), '/api/parser/ingredients', {
      method: 'POST',
      body: JSON.stringify({ parser, ingredients }),
    }),

  // Multipart image-to-recipe creation. Requires the server's group to have
  // an AI provider configured (OpenAI-compatible) -- callers must catch and
  // handle the "not enabled" error gracefully, this is not available on a
  // default/unconfigured Mealie install.
  createRecipeFromImages: (imageUris: string[], translateLanguage?: string) => {
    const form = new NativeMultipart();
    imageUris.forEach((uri, i) => {
      const extension = extensionFromUri(uri);
      form.appendFile('images', {
        uri,
        name: `image_${i}.${extension}`,
        type: mimeTypeForExtension(extension),
      });
    });
    const q = translateLanguage ? `?translateLanguage=${encodeURIComponent(translateLanguage)}` : '';
    return requestMultipart(z.string(), `/api/recipes/create/image${q}`, 'POST', form);
  },

  // Comments
  getComments: (slug: string) =>
    request(z.array(schemas.commentSchema), `/api/recipes/${slug}/comments`),

  // Comments live under a top-level /api/comments router, NOT nested under
  // /api/recipes -- confirmed against Mealie's actual router registration
  // (`APIRouter(prefix="/comments", ...)`), which only mounts a GET for
  // listing a recipe's comments under /api/recipes/{slug}/comments (see
  // getComments above); create/delete are both under /api/comments itself.
  // The old /api/recipes/comments path here doesn't exist on any Mealie
  // version and would 404/405 every time -- this was never exercised
  // against a live server before shipping.
  addComment: (recipeId: string, text: string) =>
    request(schemas.commentSchema, '/api/comments', {
      method: 'POST',
      body: JSON.stringify({ recipeId, text }),
    }),

  deleteComment: (commentId: string) =>
    requestVoid(`/api/comments/${commentId}`, { method: 'DELETE' }),

  // Shopping labels
  getShoppingLabels: () =>
    request(schemas.pageSchema(schemas.labelSchema), '/api/groups/labels?perPage=-1'),

  // Add one or more recipes' ingredients to a shopping list in a single request.
  // The endpoint takes a JSON array even for one recipe — omitting
  // recipeIngredients lets the server pull each recipe's full ingredient list itself.
  // Repeated IDs are intentional for separate planned meals: each occurrence
  // contributes its quantity, as in Mealie's bulk shopping-list operation.
  addRecipesToShoppingList: (listId: string, recipeIds: string[], recipeIncrementQuantity = 1, actor?: ShoppingActor, scope?: ShoppingRequestScope, ingredients?: RecipeIngredient[], withoutQuantities = false): Promise<ShoppingListWithItems> => {
    if (ingredients && (recipeIds.length !== 1 || ingredients.length === 0)) throw new Error('Invalid ingredient selection');
    if (!Number.isFinite(recipeIncrementQuantity) || recipeIncrementQuantity <= 0) {
      throw new Error('La quantité de recette doit être un nombre positif.');
    }
    const submit = async () => {
      const loaded = new Map<string, Promise<RecipeIngredient[]>>();
      // Resolve every recipe before the single write; a failed read cannot add a partial batch.
      const payloads = await Promise.all(recipeIds.map(async recipeId => {
        const payload: ShoppingRecipePayload = { recipeId, recipeIncrementQuantity };
        if (withoutQuantities) {
          if (!ingredients && !loaded.has(recipeId)) loaded.set(recipeId,
            request(schemas.recipeSchema, `/api/recipes/${encodeURIComponent(recipeId)}`, {}, scope).then(recipe => recipe.recipeIngredient));
          payload.recipeIngredients = ingredientsWithoutQuantities(ingredients ?? await loaded.get(recipeId)!);
        } else if (ingredients) payload.recipeIngredients = ingredients;
        return payload;
      }));
      return request(schemas.shoppingDetailSchema, `/api/households/shopping/lists/${listId}/recipe`, {
        method: 'POST', body: JSON.stringify(payloads),
      }, scope, { screen: 'shopping', listId, recipeIds });
    };
    if (!actor) return submit();
    return (async () => {
      const before = await api.getShoppingList(listId, scope);
      const added = await submit();
      try {
        await recordShoppingAdditions(before.listItems, added.listItems, actor, {
          readList: id => api.getShoppingList(id, scope),
          update: item => api.updateShoppingItem(item.id, item, scope),
        }, { recipeIds });
        return await api.getShoppingList(listId, scope);
      } catch (error) {
        if (error instanceof ShoppingAttributionError) throw error;
        throw new ShoppingAttributionError(0);
      }
    })();
  },

  // Asks the server to decrement this recipe's contribution. Shopping items
  // may have been merged or edited: this is not a lossless undo of an addition.
  // Route and recipeDecrementQuantity match Mealie's published schema.
  removeRecipeFromShoppingList: (listId: string, recipeId: string, decrementQuantity = 1, scope?: ShoppingRequestScope, name?: string) =>
    request(schemas.shoppingDetailSchema, `/api/households/shopping/lists/${listId}/recipe/${recipeId}/delete`, {
      method: 'POST',
      body: JSON.stringify({ recipeDecrementQuantity: decrementQuantity }),
    }, scope, { screen: 'shopping', listId, name, recipeId }),

  // "What can I make?" — suggests recipes from foods/tools you have on hand.
  getRecipeSuggestions: (params: { foods?: string[]; tools?: string[]; limit?: number }) => {
    const q = new URLSearchParams();
    q.set('limit', String(params.limit ?? 20));
    // Mealie's own default keeps only recipes missing at most 5 other foods, so one chosen
    // ingredient found nothing; Mealie web asks for 20 and ranks the closest recipes first.
    q.set('maxMissingFoods', '20');
    q.set('maxMissingTools', '20');
    params.foods?.forEach(f => q.append('foods', f));
    params.tools?.forEach(t => q.append('tools', t));
    return request(z.object({ items: z.array(schemas.suggestionSchema) }), `/api/recipes/suggestions?${q}`);
  },

  // Get a random recipe (two requests: first to get total pages, second to fetch random page).
  // Accepts the same filter/cookbook params as getRecipes to scope the pick.
  getRandomRecipe: async (params?: Omit<RecipeQueryParams, 'page' | 'perPage'>): Promise<RecipeSummary | null> => {
    const first = await request(schemas.pageSchema(schemas.recipeSummarySchema), `/api/recipes?${buildRecipeQuery({ ...params, page: 1, perPage: 1 })}`);
    if (!first.total) return null;
    const randomPage = Math.ceil(Math.random() * first.total_pages);
    const data = await request(schemas.pageSchema(schemas.recipeSummarySchema), `/api/recipes?${buildRecipeQuery({ ...params, page: randomPage, perPage: 1 })}`);
    return data.items[0] ?? null;
  },
};
