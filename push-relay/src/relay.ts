import { z } from 'zod';
import {
  clientEvent, enrollment, groupHeader, householdHeader, installationHeader, installationIdentity, instanceHeader,
  preferenceChange, previewLabel, pushPath, pushServerUrl, userHeader, type PushStatus, type PushTarget,
} from '../../src/lib/push/contract.ts';
import { MealieDirectory, RequestError, managesHousehold, resolveMode, sha256, type MealieFetch, type Member } from './instance.ts';
import { photoResponse } from './photos.ts';
import type { Caller, PushStore } from './store.ts';

export type RelayDeps = {
  store: PushStore;
  publicUrl?: string;
  mealie: MealieFetch;
  now?: () => number;
  /** Runs work after the response (Worker `waitUntil`); used to dispatch at once. */
  background?: (task: Promise<unknown>) => void;
  dispatch?: () => Promise<void>;
  /** Optional shared limiter (Workers Rate Limiting binding); false means over the limit. */
  limit?: (key: string) => Promise<boolean>;
};

const uuid = z.uuid();
const channelPart = z.uuid({ version: 'v8' });
const routePrefix = pushPath + '/';
const maxBody = 96_000;
const eventsPerMinute = 120;

type Answer = PushStatus | PushTarget | { ok: boolean } | { queued: true }
  | { version: 1; available: boolean; mode?: 'verified' | 'open'; previews?: boolean; photos?: boolean; portraits?: boolean };

function json(status: number, value?: Answer) {
  return new Response(value === undefined ? null : JSON.stringify(value), {
    status,
    headers: value === undefined ? { 'Cache-Control': 'no-store' }
      : { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' },
  });
}

async function body<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new RequestError(415);
  if (Number(request.headers.get('content-length') ?? 0) > maxBody) throw new RequestError(413);
  const text = await request.text();
  if (text.length > maxBody) throw new RequestError(413);
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new RequestError(400); }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new RequestError(400);
  return parsed.data;
}

/** Channel of a household whose Mealie the relay verified: the instance stays part of the key. */
const verifiedChannel = async (instance: string, member: Pick<Member, 'groupId' | 'householdId'>) =>
  'v:' + await sha256(JSON.stringify([instance, member.groupId, member.householdId]));
/** A shared capability, not a verified identity. LAN and VPN addresses may differ. */
const openChannel = async (first: string, second: string) =>
  'o:' + await sha256(JSON.stringify([first, second]));

const unavailableStatus: PushStatus = { version: 1, available: false, householdManager: false, installation: null };

export function createRelay(deps: RelayDeps) {
  const { store, mealie } = deps;
  const now = deps.now ?? Date.now;
  const quotas = new Map<string, { count: number; until: number }>();

  function withinQuota(key: string) {
    const time = now();
    const quota = quotas.get(key);
    if (quota && quota.until > time) return ++quota.count <= eventsPerMinute;
    if (quotas.size >= 8192) for (const [entry, value] of quotas) if (value.until <= time) quotas.delete(entry);
    if (quotas.size >= 8192) return false;
    quotas.set(key, { count: 1, until: time + 60_000 });
    return true;
  }

  type Background = RelayDeps['background'];
  function kick(background: Background) {
    if (background) background(deps.dispatch ? deps.dispatch().catch(() => {}) : Promise.resolve());
  }

  async function directoryRead<T>(read: () => Promise<T>) {
    try {
      return await read();
    } catch (error) {
      if (error instanceof RequestError && (error.status === 401 || error.status === 403)) throw error;
      throw new RequestError(503);
    }
  }

  async function handle(request: Request, background: Background): Promise<Response> {
    const path = new URL(request.url).pathname;
    const method = request.method;
    if (method === 'GET' && path === '/health') return json(200, { ok: true });
    if (!path.startsWith(routePrefix)) throw new RequestError(404);
    const route = path.slice(routePrefix.length);
    // The Worker URL comes from the platform. Node uses its configured external HTTPS address.
    const publicUrl = pushServerUrl(deps.publicUrl ?? new URL(request.url).origin, true);
    if (method === 'GET' && route.startsWith('photos/')) {
      const match = /^photos\/([a-f0-9-]{36})\.(jpg|png)$/.exec(route);
      if (!publicUrl || !match || !uuid.safeParse(match[1]).success) throw new RequestError(404);
      const photo = await store.photo(match[1], now());
      if (!photo || photo.startsWith('iVBOR') !== (match[2] === 'png')) throw new RequestError(404);
      return photoResponse(photo);
    }
    const instance = pushServerUrl(request.headers.get(instanceHeader) ?? '');
    const key = uuid.safeParse(request.headers.get(installationHeader));
    const id = instance && key.success ? await sha256(installationIdentity(key.data, instance)) : undefined;
    // Revocation needs only the installation secret, whatever the instance's mode is now.
    if (method === 'DELETE' && route === 'installation' && id) {
      if (await store.device(id)) await store.revoke(id, now());
      return json(204);
    }
    const mode = instance ? await resolveMode(instance, mealie, store, now()) : 'unavailable';
    if (method === 'GET' && route === 'availability') {
      return json(200, mode === 'unavailable' ? { version: 1, available: false } : { version: 1, available: true, mode, previews: true, photos: Boolean(publicUrl), portraits: Boolean(publicUrl) });
    }
    if (!instance || mode === 'unavailable') throw new RequestError(404);

    let caller: Caller;
    let verifiedName: string | undefined;
    let members: () => Promise<ReadonlyMap<string, { manager: boolean }> | null>;
    if (mode === 'verified') {
      const token = request.headers.get('authorization')?.match(/^Bearer (\S{1,8192})$/i)?.[1];
      if (!token) throw new RequestError(401);
      const directory = new MealieDirectory(instance, mealie);
      const profile = await directoryRead(() => directory.self(token));
      verifiedName = previewLabel(profile.fullName) ?? previewLabel(profile.username);
      caller = { id: profile.id, channel: await verifiedChannel(instance, profile), manager: managesHousehold(profile) };
      members = () => directoryRead(() => directory.members(profile, token));
    } else {
      // Retire legacy channels named by the two unmodified Mealie UUIDv4 identifiers.
      const first = channelPart.safeParse(request.headers.get(groupHeader));
      const second = channelPart.safeParse(request.headers.get(householdHeader));
      const userId = uuid.safeParse(request.headers.get(userHeader));
      if (!first.success || !second.success || !userId.success) {
        if (method === 'GET' && route === 'status') return json(200, unavailableStatus);
        throw new RequestError(404);
      }
      caller = { id: userId.data, channel: await openChannel(first.data, second.data), manager: false };
      members = async () => null;
    }

    const address = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-relay-client-ip');
    if (mode === 'open' && method === 'PUT' && route === 'installation' && address) {
      const key = 'enroll:' + address;
      if (!withinQuota(key) || (deps.limit && !(await deps.limit(key)))) throw new RequestError(429);
    }
    if (method === 'POST' && route === 'client-events') {
      if (!withinQuota(JSON.stringify([caller.channel, caller.id]))) throw new RequestError(429);
      // Household-channel callers name their own channel, so the sender's address is limited too.
      if (address && !withinQuota('ip:' + address)) throw new RequestError(429);
      if (deps.limit && !(await deps.limit(caller.channel))) throw new RequestError(429);
      if (deps.limit && address && !(await deps.limit('ip:' + address))) throw new RequestError(429);
      const event = await body(request, clientEvent);
      if (mode === 'verified') event.preview = { ...event.preview, actor: verifiedName };
      if (event.kind === 'memberJoined' && !caller.manager) throw new RequestError(403);
      if (await store.acceptEvent(caller, await members(), event, now(), publicUrl)) kick(background);
      return json(202, { queued: true });
    }

    const status = async (): Promise<PushStatus> => {
      const device = id ? await store.ownDevice(id, caller) : null;
      return {
        version: 1, available: true, householdManager: caller.manager,
        installation: device ? { id: device.id, enabled: device.enabled && device.expires_at > now(), events: device.events } : null,
      };
    };
    if (method === 'GET' && route === 'status') return json(200, await status());
    if (!id) throw new RequestError(404);
    if (method === 'PUT' && route === 'installation') {
      const result = await store.register(id, caller, await body(request, enrollment), now());
      if (result === 'conflict') throw new RequestError(409);
      if (result === 'full') throw new RequestError(429);
      return json(200, await status());
    }
    const device = await store.ownDevice(id, caller);
    if (!device) throw new RequestError(404);
    if (method === 'PATCH' && route === 'installation') {
      if (!(await store.update(id, caller, await body(request, preferenceChange)))) throw new RequestError(403);
      return json(200, await status());
    }
    if (method === 'POST' && route === 'test') {
      if (!(await store.enqueueTest(device, now()))) throw new RequestError(429);
      kick(background);
      return json(202, { queued: true });
    }
    const message = uuid.safeParse(route.startsWith('messages/') ? route.slice(9) : '');
    if (method === 'GET' && message.success) {
      const target = await store.message(device, message.data, now());
      if (target) return json(200, target);
    }
    throw new RequestError(404);
  }

  /** `background` overrides the default per request, e.g. the Worker's `ctx.waitUntil`. */
  return async (request: Request, background: Background = deps.background) => {
    try {
      return await handle(request, background);
    } catch (error) {
      if (error instanceof RequestError) return json(error.status, { ok: false });
      console.warn('Push relay request failed');
      return json(500, { ok: false });
    }
  };
}
