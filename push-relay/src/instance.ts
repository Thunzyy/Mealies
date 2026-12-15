import { z } from 'zod';
import type { Mode, PushStore } from './store.ts';

export class RequestError extends Error {
  readonly status: number;

  constructor(status: number) {
    super('HTTP ' + status);
    this.status = status;
  }
}

/** Reads HTTPS JSON without following redirects. Throws on network failure. */
export type MealieFetch = (url: string, token?: string) => Promise<{ status: number; body: unknown }>;

export async function sha256(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

const privateV4: [number, number][] = [
  [0x00000000, 8], [0x0a000000, 8], [0x64400000, 10], [0x7f000000, 8], [0xa9fe0000, 16], [0xac100000, 12],
  [0xc0000000, 24], [0xc0000200, 24], [0xc0586300, 24], [0xc0a80000, 16], [0xc6120000, 15], [0xc6336400, 24],
  [0xcb007100, 24], [0xe0000000, 4], [0xf0000000, 4],
];

function ipv4(host: string) {
  const parts = host.split('.');
  if (parts.length !== 4 || parts.some(part => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return;
  return parts.reduce((value, part) => value * 256 + Number(part), 0);
}

export function isPublicIpv4(host: string) {
  const value = ipv4(host);
  if (value === undefined) return false;
  return !privateV4.some(([base, bits]) => Math.floor(value / 2 ** (32 - bits)) === Math.floor(base / 2 ** (32 - bits)));
}

export function isPublicIpv6(host: string) {
  const first = Number.parseInt(host.split(':')[0] || '0', 16);
  if (!Number.isFinite(first) || (first & 0xe000) !== 0x2000) return false;
  const lower = host.toLowerCase();
  return !lower.startsWith('2001:db8') && !lower.startsWith('2002:') && !/^2001:0?[01]?[0-9a-f]{0,2}:/.test(lower)
    && !lower.startsWith('3fff:');
}

/** Whether the URL's host could be on the public internet, judged without DNS. */
export function publicHost(value: string) {
  const host = new URL(value).hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (host.includes(':')) return isPublicIpv6(host);
  if (/^[\d.]+$/.test(host)) return isPublicIpv4(host);
  return host.includes('.') && !/\.(?:localhost|local|internal|lan|home\.arpa)$/.test(host);
}

const about = z.object({ version: z.string() });

async function answersAsMealie(url: string, fetcher: MealieFetch) {
  const { status, body } = await fetcher(url);
  return { status, mealie: status >= 200 && status < 300 && about.safeParse(body).success };
}

const hour = 60 * 60_000;
const retrySoon = 5 * 60_000;

/**
 * Decides how the relay treats a Mealie instance. A Mealie that answers its public
 * about endpoint over HTTPS is verified with the member's token. HTTP belongs
 * to the phone's network, even when its private DNS uses a public-looking name.
 * A public host that fails transiently (429, 5xx) is unavailable for a few minutes,
 * so members of a public Mealie never enrol in a household channel during an outage.
 * Anything else (private address, auth proxy, no Mealie at that address, no network
 * route) joins household channels without a token.
 */
export async function resolveMode(instance: string, fetcher: MealieFetch, store: PushStore, now: number): Promise<Mode> {
  if (!instance.startsWith('https:') || !publicHost(instance)) return 'open';
  const id = await sha256(instance);
  const cached = await store.instanceMode(id, now);
  if (cached) return cached;
  let mode: Mode = 'open';
  let lifetime = hour;
  try {
    const probe = await answersAsMealie(instance + '/api/app/about', fetcher);
    if (probe.mealie) mode = 'verified';
    else if (probe.status === 429 || probe.status >= 500) [mode, lifetime] = ['unavailable', retrySoon];
  } catch {
    // No route to the instance: household channel, checked again soon in case it was an outage.
    lifetime = retrySoon;
  }
  await store.saveInstanceMode(id, mode, now, lifetime);
  return mode;
}

export const member = z.object({
  id: z.uuid(), groupId: z.uuid(), householdId: z.uuid(),
  fullName: z.string().nullish(), username: z.string().nullish(),
  admin: z.boolean().optional(), canManageHousehold: z.boolean().optional(),
});
export type Member = z.infer<typeof member>;
export const managesHousehold = (user: Member) => user.admin === true || user.canManageHousehold === true;

export class MealieDirectory {
  private readonly baseUrl: string;
  private readonly fetcher: MealieFetch;

  constructor(baseUrl: string, fetcher: MealieFetch) {
    this.baseUrl = baseUrl;
    this.fetcher = fetcher;
  }

  private async read<T>(path: string, token: string, schema: z.ZodType<T>) {
    const { status, body } = await this.fetcher(this.baseUrl + path, token);
    if (status < 200 || status >= 300) throw new RequestError(status);
    return schema.parse(body);
  }

  self(token: string) {
    return this.read('/api/users/self', token, member);
  }

  async members(account: Member, token: string) {
    const { items, total } = await this.read('/api/households/members?perPage=-1', token,
      z.object({ items: member.array(), total: z.int().nonnegative() }));
    if (items.length !== total || !items.some(user => user.id === account.id)
        || items.some(user => user.householdId !== account.householdId || user.groupId !== account.groupId)) {
      throw new Error('Invalid Mealie household directory');
    }
    return new Map(items.map(user => [user.id, { manager: managesHousehold(user) }]));
  }
}

/** Mealie reads for hosts with a standard `fetch` (Workers): no redirects, 5 s, 2 MB. */
export const fetchMealie: MealieFetch = async (url, token) => {
  if (new URL(url).protocol !== 'https:') throw new Error('Mealie relay reads require HTTPS');
  const headers = new Headers({ Accept: 'application/json' });
  if (token) headers.set('Authorization', 'Bearer ' + token);
  const response = await fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(5000) });
  if (response.status < 200 || response.status >= 300) {
    await response.body?.cancel();
    return { status: response.status, body: null };
  }
  const text = await response.text();
  if (text.length > 2_000_000) return { status: 502, body: null };
  try { return { status: response.status, body: JSON.parse(text) }; }
  catch { return { status: response.status, body: null }; }
};
