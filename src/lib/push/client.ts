import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import { fetch as expoFetch } from 'expo/fetch';
import * as SecureStore from 'expo-secure-store';
import { z } from 'zod';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MealieHttpError, request, requestVoid, type ShoppingRequestScope } from '../mealieApi';
import { eventFlags, groupHeader, householdHeader, installationHeader, instanceHeader, pushPath, pushServerUrl, pushStatus,
  relayAvailability, target, userHeader, type ClientEvent, type PushLanguage, type PushPreferenceChange, type RelayMode,
} from './contract';
import { activePushRelay, defaultPushRelay } from './relay';

const storageKey = 'mealie_mobile.push_installations.v1';
const savedInstallation = z.object({ server: z.string(), relay: z.string().optional(), account: z.string(),
  secret: z.uuidv4(), revoked: z.boolean() });
type SavedInstallation = z.infer<typeof savedInstallation>;
const unavailable = { version: 1, available: false, householdManager: false, installation: null } as const;
/** A session as the relay sees it: the Mealie member names its household when the relay cannot reach Mealie. */
export type PushScope = ShoppingRequestScope & {
  member?: { id: string; groupId?: string | null; householdId?: string | null };
};
const relayModes = new Map<string, { mode: RelayMode; previews: boolean; photos: boolean; portraits: boolean }>();
const devicePreference = z.object({ paused: z.boolean(), events: eventFlags.optional() });
type DevicePreference = z.infer<typeof devicePreference>;
const permissionKey = 'mealie_mobile.push_permission_requested';
let writes: Promise<void> = Promise.resolve();

async function readKeys() {
  const saved = await SecureStore.getItemAsync(storageKey);
  return saved ? savedInstallation.array().parse(JSON.parse(saved)) : [];
}

function updateKeys<T>(update: (items: SavedInstallation[]) => T) {
  const write = writes.then(async () => {
    const items = await readKeys();
    const result = update(items);
    await SecureStore.setItemAsync(storageKey, JSON.stringify(items));
    return result;
  });
  writes = write.then(() => undefined, () => undefined);
  return write;
}

type PushUser = { id: string; groupId?: string | null; householdId?: string | null };

function accountKey(server: string, user: PushUser, relay: string | undefined) {
  const identity = [server.replace(/\/+$/, ''), user.id, user.groupId, user.householdId];
  return JSON.stringify(relay ? [...identity, relay] : identity);
}

export function pushAccountKey(server: string, user: PushUser, relay = activePushRelay()) {
  return accountKey(server, user, relay);
}

/** Where pause and event choices live: the household's, kept when the user switches relay. */
export function pushChoiceKey(server: string, user: PushUser) {
  return accountKey(server, user, defaultPushRelay);
}

export async function pushDevicePreference(account: string): Promise<DevicePreference> {
  const saved = await AsyncStorage.getItem('mealie_mobile.push_choice:' + account);
  if (saved) {
    try { return devicePreference.parse(JSON.parse(saved)); }
    catch { /* Invalid data cannot be used as an enrollment preference. */ }
  }
  return { paused: false };
}

export function savePushDevicePreference(account: string, preference: DevicePreference) {
  return AsyncStorage.setItem('mealie_mobile.push_choice:' + account, JSON.stringify(preference));
}

export async function reserveAutomaticPermissionPrompt() {
  if (await AsyncStorage.getItem(permissionKey)) return false;
  await AsyncStorage.setItem(permissionKey, '1');
  return true;
}

export async function currentPushKey(account: string) {
  await writes;
  return (await readKeys()).find(item => item.account === account && !item.revoked)?.secret;
}

function headers(key?: string) {
  return key ? { [installationHeader]: key } : undefined;
}

const privateHousehold = z.object({
  id: z.uuid(), groupId: z.uuid(), preferences: z.object({ id: z.uuidv4() }),
  users: z.array(z.object({ id: z.uuid() })).min(1),
});

// Two UUIDv8 halves keep the existing relay wire format without revealing Mealie's IDs.
function channelPart(hex: string) {
  return [hex.slice(0, 8), hex.slice(8, 12), '8' + hex.slice(13, 16), '8' + hex.slice(17, 20), hex.slice(20, 32)].join('-');
}

async function deriveChannel(relay: string, scope: PushScope) {
  const { id, groupId, householdId } = scope.member ?? {};
  if (!id || !groupId || !householdId) return;
  const home = await request(privateHousehold, '/api/households/self', {}, scope);
  const members = home.users.map(user => user.id).sort();
  if (home.id !== householdId || home.groupId !== groupId || !members.includes(id)
      || home.preferences.id === householdId || home.preferences.id === groupId) return;
  // LAN and VPN addresses may differ. The authenticated household, roster and relay must match.
  const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256,
    JSON.stringify(['mealie-mobile/open/v2', relay, groupId, householdId, home.preferences.id, members]));
  return { [groupHeader]: channelPart(digest), [householdHeader]: channelPart(digest.slice(32)), [userHeader]: id };
}

// Share one authenticated read across a burst of writes. A foreground status check always refreshes it.
const channels = new WeakMap<PushScope, { relay: string; until: number; value: ReturnType<typeof deriveChannel> }>();
function openIdentity(relay: string, scope: PushScope) {
  const cached = channels.get(scope);
  if (cached?.relay === relay && cached.until > Date.now()) return cached.value;
  const value = deriveChannel(relay, scope);
  channels.set(scope, { relay, until: Date.now() + 30_000, value });
  return value.catch(error => {
    if (channels.get(scope)?.value === value) channels.delete(scope);
    throw error;
  });
}

async function managedRequest(relay: string, server: string, path: string, options: RequestInit,
  identity?: Record<string, string>) {
  const instance = pushServerUrl(server);
  if (!instance || !pushServerUrl(relay, true)) throw new MealieHttpError(404, 'No secure managed push service');
  const requestHeaders = new Headers(options.headers);
  requestHeaders.set(instanceHeader, instance);
  requestHeaders.set('Accept', 'application/json');
  if (options.body) requestHeaders.set('Content-Type', 'application/json');
  for (const [name, value] of Object.entries(identity ?? {})) requestHeaders.set(name, value);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await expoFetch(relay + pushPath + path, {
      ...options, headers: requestHeaders, credentials: 'omit', redirect: 'error', signal: controller.signal,
    });
    if (!response.ok) throw new MealieHttpError(response.status, 'Managed push request failed');
    if (options.method === 'DELETE') {
      if (response.status !== 204) throw new Error('Installation not revoked');
      return null;
    }
    return z.json().parse(await response.json());
  } finally {
    clearTimeout(timeout);
  }
}

const modeKey = (relay: string, server: string) => JSON.stringify([relay, pushServerUrl(server)]);

/** Asks the relay how it treats this Mealie instance; false when the relay cannot serve it. */
async function readRelayMode(relay: string, scope: PushScope): Promise<RelayMode | false> {
  if (!scope.isCurrent()) throw new Error('Session changed');
  const response = relayAvailability.parse(await managedRequest(relay, scope.serverUrl, '/availability', {}));
  if (!scope.isCurrent()) throw new Error('Session changed');
  if (!response.available) {
    relayModes.delete(modeKey(relay, scope.serverUrl));
    return false;
  }
  // A relay without modes verifies every instance it accepts.
  const mode = response.mode ?? 'verified';
  relayModes.set(modeKey(relay, scope.serverUrl), { mode, previews: response.previews === true, photos: response.photos === true, portraits: response.portraits === true });
  return mode;
}

async function scopedRead<T>(scope: PushScope, schema: z.ZodType<T>, path: string, options: RequestInit, event?: ClientEvent) {
  if (!scope.isCurrent()) throw new Error('Session changed');
  const relay = activePushRelay();
  let result: T;
  if (relay) {
    // One relay for the whole request: a relay switched meanwhile never receives this session's token.
    const mode = relayModes.get(modeKey(relay, scope.serverUrl))?.mode ?? await readRelayMode(relay, scope);
    const identity = mode === 'open' ? await openIdentity(relay, scope)
      : mode === 'verified' && scope.token && pushServerUrl(scope.serverUrl, true)
        ? { Authorization: 'Bearer ' + scope.token } : undefined;
    if (!scope.isCurrent() || relay !== activePushRelay()) throw new Error('Session changed');
    if (!identity) throw new MealieHttpError(404, 'Push relay unavailable for this session');
    const features = relayModes.get(modeKey(relay, scope.serverUrl));
    if (event && features?.previews) {
      options.body = JSON.stringify({ ...event, photo: features.photos ? event.photo : undefined,
        avatar: features.photos && features.portraits ? event.avatar : undefined });
    }
    result = schema.parse(await managedRequest(relay, scope.serverUrl, path, options, identity));
  } else {
    // Older builds can use a push endpoint on Mealie itself. Never use that fallback on HTTP.
    if (!pushServerUrl(scope.serverUrl, true)) throw new MealieHttpError(404, 'No secure push service');
    result = await request(schema, pushPath + path, options, scope);
  }
  if (!scope.isCurrent()) throw new Error('Session changed');
  return result;
}

export async function loadPushStatus(scope: PushScope, key?: string) {
  channels.delete(scope);
  const relay = activePushRelay();
  try {
    if (relay && !(await readRelayMode(relay, scope))) return unavailable;
    return await scopedRead(scope, pushStatus, '/status', { headers: headers(key) });
  } catch (error) {
    if (error instanceof MealieHttpError && (error.status === 404
      || (relay && (error.status === 401 || error.status === 403)))) {
      return unavailable;
    }
    throw error;
  }
}

export async function enrollPush(scope: PushScope, key: string, token: string, language: PushLanguage, activate: boolean,
  events?: DevicePreference['events']) {
  const relay = activePushRelay();
  try {
    return await scopedRead(scope, pushStatus, '/installation', {
      method: 'PUT', headers: headers(key), body: JSON.stringify({ token, language, activate, events }),
    });
  } finally {
    // An enrollment response can arrive after the account's logout revocation.
    if (relay && !scope.isCurrent()) {
      await revokeManagedInstallation(relay, scope.serverUrl, key).catch(() => {});
    }
  }
}

export function updatePush(scope: PushScope, key: string, change: PushPreferenceChange) {
  return scopedRead(scope, pushStatus, '/installation', {
    method: 'PATCH', headers: headers(key), body: JSON.stringify(change),
  });
}

export async function publishClientEvent(scope: PushScope, event: ClientEvent) {
  const send = (payload: ClientEvent) => scopedRead(scope, z.object({ queued: z.literal(true) }), '/client-events', {
    method: 'POST', body: JSON.stringify({ ...payload, preview: undefined, photo: undefined, avatar: undefined }),
  }, payload);
  try { return await send(event); }
  catch (error) {
    if ((!event.photo && !event.avatar) || !(error instanceof MealieHttpError) || ![400, 413, 422].includes(error.status)) throw error;
    return send({ ...event, photo: undefined, avatar: undefined });
  }
}

export function openPush(scope: PushScope, key: string, message: string) {
  return scopedRead(scope, target, '/messages/' + encodeURIComponent(message), { headers: headers(key) });
}

export function savePushKey(scope: ShoppingRequestScope, account: string, replace?: string) {
  return updateKeys(items => {
    if (!scope.isCurrent()) throw new Error('Session changed');
    const existing = items.find(item => item.account === account && !item.revoked);
    if (existing && existing.secret !== replace) return existing.secret;
    if (existing) existing.revoked = true;
    const secret = randomUUID();
    items.push({ server: scope.serverUrl, relay: activePushRelay(), account, secret, revoked: false });
    return secret;
  });
}

function canRevoke(item: SavedInstallation, scope: ShoppingRequestScope) {
  const relay = activePushRelay();
  return item.relay === relay && (relay !== undefined || item.server === scope.serverUrl);
}

async function revokeManagedInstallation(relay: string, server: string, key: string) {
  await managedRequest(relay, server, '/installation', { method: 'DELETE', headers: headers(key) });
}

/** A revoked key waiting for its DELETE, on the relay that enrolled it even after the user switched relay. */
function pendingRevocation(item: SavedInstallation, scope: ShoppingRequestScope) {
  return item.revoked && (item.relay !== undefined || item.server === scope.serverUrl);
}

async function flushRevocations(scope: ShoppingRequestScope) {
  for (const item of await readKeys()) {
    if (!pendingRevocation(item, scope) || !scope.isCurrent()) continue;
    try {
      if (item.relay) await revokeManagedInstallation(item.relay, item.server, item.secret);
      else if (pushServerUrl(scope.serverUrl, true)) {
        await requestVoid(pushPath + '/installation', { method: 'DELETE', headers: headers(item.secret) }, scope);
      } else continue;
      await updateKeys(items => {
        const index = items.findIndex(saved => saved.secret === item.secret);
        if (index >= 0) items.splice(index, 1);
      });
    } catch { /* The next session on this relay retries the revocation. */ }
  }
}

export async function revokeOtherPushKeys(scope: ShoppingRequestScope, account?: string) {
  if (!(await readKeys()).some(item => pendingRevocation(item, scope)
    || (canRevoke(item, scope) && item.account !== account))) return;
  await updateKeys(items => {
    if (!scope.isCurrent()) return;
    for (const item of items) {
      if (canRevoke(item, scope) && item.account !== account) item.revoked = true;
    }
  });
  const revoke = flushRevocations(scope);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([revoke, new Promise<void>(resolve => { timeout = setTimeout(resolve, 2000); })]);
  } finally {
    clearTimeout(timeout);
  }
}
