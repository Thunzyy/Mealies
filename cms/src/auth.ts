import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { z } from 'zod';
import type { Env } from './worker';

type AuthEnv = Pick<Env, 'DB' | 'ADMIN_TOKEN' | 'AUTOMATION_TOKEN' | 'AUTH_LIMIT' | 'PUBLIC_ORIGIN' | 'ACCESS_TEAM_DOMAIN' | 'ACCESS_AUD' | 'ACCESS_ADMIN_EMAIL'>;

export class AuthError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
// The identifier is an e-mail, or the plain name « admin » (handy for a local test account).
const credentials = z.object({ email: z.union([z.email().max(254), z.literal('admin')]).transform(value => value.toLowerCase()), password: z.string().min(1).max(128) }).strict();
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const sessionName = '__Host-mealie_admin';
const setupName = '__Host-mealie_setup';
const sessionLifetime = 12 * 60 * 60;
const idleMs = 30 * 60_000;
const cookie = (name: string, token: string, seconds: number) => `${name}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${seconds}`;
const sessionCookie = (token: string) => cookie(sessionName, token, sessionLifetime);
const readCookie = (request: Request, name: string) => {
  const value = request.headers.get('Cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(`${name}=`))?.slice(name.length + 1) ?? '';
  return /^[a-f0-9]{64}$/.test(value) ? value : '';
};
export async function matchesToken(supplied: string, expected: string | undefined): Promise<boolean> {
  if (!expected || expected.length < 32 || supplied.length > 512) return false;
  return timingSafeEqual(Buffer.from(digest(supplied), 'hex'), Buffer.from(digest(expected), 'hex'));
}
// Behind a tunnel the runtime sees its local listener, not the browser's origin.
export function requireSameOrigin(request: Request, publicOrigin?: string) {
  if (request.headers.get('Origin') !== (publicOrigin || new URL(request.url).origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
    throw new AuthError(403, 'Cette action doit être effectuée depuis le CMS.');
  }
}
async function account(env: AuthEnv) {
  return env.DB.prepare('SELECT email,password_hash,password_salt FROM admin_account WHERE id=1').first<{email:string;password_hash:string;password_salt:string}>();
}
function usesAccess(env: AuthEnv) {
  return !!(env.ACCESS_TEAM_DOMAIN || env.ACCESS_AUD || env.ACCESS_ADMIN_EMAIL);
}

// Reads (including background polling) never keep an unattended dashboard signed in.
// The same predicate guards activity updates so an expired session cannot be revived.
const validSession = 'token_hash=? AND created_at>? AND last_seen_at>?';
async function hasSession(request: Request, env: AuthEnv, activity = false) {
  if (usesAccess(env)) return null;
  const token = readCookie(request, sessionName);
  if (!token) return null;
  const now = Date.now();
  const args = [digest(token), new Date(now - sessionLifetime * 1000).toISOString(), now - idleMs];
  const query = activity
    ? env.DB.prepare(`UPDATE admin_sessions SET last_seen_at=MAX(last_seen_at,?) WHERE ${validSession} RETURNING token_hash`).bind(now, ...args)
    : env.DB.prepare(`SELECT token_hash FROM admin_sessions WHERE ${validSession}`).bind(...args);
  return await query.first() ? token : null;
}
async function hasSetup(request: Request, env: AuthEnv) {
  const token = readCookie(request, setupName);
  return !!token && !!await env.DB.prepare('SELECT token_hash FROM admin_setup_sessions WHERE token_hash=? AND expires_at>?').bind(digest(token), Date.now()).first();
}
// Cloudflare Access signs the identity it checked; the CMS trusts only that signature,
// since the LAN port can be reached without going through Access.
const accessClaims = z.object({ aud: z.union([z.string(), z.array(z.string())]), iss: z.string(), email: z.string(), exp: z.number(), nbf: z.number().optional() });
const accessKeys = z.object({ keys: z.array(z.object({ kid: z.string(), kty: z.literal('RSA'), n: z.string(), e: z.string() })) });
let keyCache: { team: string; fetchedAt: number; keys: Map<string, CryptoKey> } | null = null;
async function signingKey(team: string, kid: string) {
  const stale = !keyCache || keyCache.team !== team || Date.now() - keyCache.fetchedAt > 3_600_000;
  // Refresh early on an unknown kid (key rotation), at most once a minute.
  if (stale || (!keyCache!.keys.has(kid) && Date.now() - keyCache!.fetchedAt > 60_000)) {
    const response = await fetch(`${team}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(5_000) });
    if (!response.ok) return null;
    const keys = new Map<string, CryptoKey>();
    for (const jwk of accessKeys.parse(await response.json()).keys) {
      keys.set(jwk.kid, await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
    }
    keyCache = { team, fetchedAt: Date.now(), keys };
  }
  return keyCache!.keys.get(kid) ?? null;
}
async function accessEmail(request: Request, env: AuthEnv): Promise<string | null> {
  const team = env.ACCESS_TEAM_DOMAIN?.replace(/\/+$/, ''); const owner = env.ACCESS_ADMIN_EMAIL?.toLowerCase();
  if (!team || !env.ACCESS_AUD || !owner) return null;
  // Bypassed paths (/media) receive only the cookie, not the header Access injects.
  const token = request.headers.get('Cf-Access-Jwt-Assertion') ?? request.headers.get('Cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith('CF_Authorization='))?.slice(17);
  const parts = token?.split('.');
  if (!parts || parts.length !== 3 || token!.length > 8192) return null;
  try {
    const header = z.object({ alg: z.literal('RS256'), kid: z.string() }).parse(JSON.parse(Buffer.from(parts[0], 'base64url').toString()));
    const key = await signingKey(team, header.kid);
    if (!key || !await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, Buffer.from(parts[2], 'base64url'), new TextEncoder().encode(`${parts[0]}.${parts[1]}`))) return null;
    const claims = accessClaims.parse(JSON.parse(Buffer.from(parts[1], 'base64url').toString()));
    const seconds = Date.now() / 1000;
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== team || !audiences.includes(env.ACCESS_AUD) || claims.exp < seconds - 60 || (claims.nbf ?? 0) > seconds + 60) return null;
    return claims.email.toLowerCase() === owner ? owner : null;
  } catch { return null; }
}
export async function role(request: Request, env: AuthEnv): Promise<'admin'|'automation'> {
  const authorization = request.headers.get('Authorization');
  if (authorization) {
    const token = authorization.replace(/^Bearer /, '');
    if (await matchesToken(token, env.ADMIN_TOKEN)) return 'admin';
    if (await matchesToken(token, env.AUTOMATION_TOKEN)) return 'automation';
  } else if (await accessEmail(request, env) || await hasSession(request, env)) {
    if (!['GET', 'HEAD'].includes(request.method)) requireSameOrigin(request, env.PUBLIC_ORIGIN);
    return 'admin';
  }
  throw new AuthError(401, 'Connexion requise.');
}
async function input(request: Request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) throw new AuthError(415, 'Format JSON requis.');
  if (!request.body) throw new AuthError(400, 'Contenu requis.');
  const reader = request.body.getReader(); let text = ''; let size = 0;
  const decoder = new TextDecoder();
  while (true) {
    const part = await reader.read(); if (part.done) break;
    size += part.value.length;
    if (size > 2048) { await reader.cancel(); throw new AuthError(413, 'Contenu trop volumineux.'); }
    text += decoder.decode(part.value, { stream: true });
  }
  return credentials.parse(JSON.parse(text + decoder.decode()));
}
function hashPassword(password: string, salt: string): Promise<Buffer> {
  // OWASP scrypt profile: 16 MiB, N=2^14, r=8, p=5. Native implementation;
  // deployed Workers cap PBKDF2 below the recommended work factor.
  return new Promise((resolve, reject) => scrypt(password, salt, 32, { N:16384, r:8, p:5, maxmem:32*1024*1024 }, (error, key) => error ? reject(error) : resolve(key)));
}
async function limitLogin(request: Request, env: AuthEnv) {
  const edge = await env.AUTH_LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'local' });
  if (!edge.success) throw new AuthError(429, 'Trop de tentatives. Réessayez dans une minute.');
  // One bounded row limits distributed guessing as well as storage growth.
  const window = Math.floor(Date.now() / 60_000);
  const attempt = await env.DB.prepare('INSERT INTO admin_login_limit(id,window,attempts) VALUES(1,?,1) ON CONFLICT(id) DO UPDATE SET window=excluded.window,attempts=CASE WHEN admin_login_limit.window=excluded.window THEN admin_login_limit.attempts+1 ELSE 1 END RETURNING attempts').bind(window).first<{attempts:number}>();
  if (!attempt || attempt.attempts > 20) throw new AuthError(429, 'Trop de tentatives. Réessayez dans une minute.');
}
async function issueSession(env: AuthEnv, email: string) {
  const token = randomBytes(32).toString('hex');
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM admin_sessions WHERE created_at<=? OR last_seen_at<=?')
      .bind(new Date(now - sessionLifetime * 1000).toISOString(), now - idleMs),
    env.DB.prepare('INSERT INTO admin_sessions(token_hash,created_at,last_seen_at) VALUES(?,?,?)')
      .bind(digest(token), new Date(now).toISOString(), now),
  ]);
  return Response.json({ email }, { headers: { 'Set-Cookie': sessionCookie(token) } });
}
export async function authRoutes(request: Request, env: AuthEnv): Promise<Response|null> {
  const path = new URL(request.url).pathname;
  if (!path.startsWith('/api/admin/auth/')) return null;
  if (path === '/api/admin/auth/status' && request.method === 'GET') {
    const viaAccess = await accessEmail(request, env);
    if (viaAccess) return Response.json({ configured: true, email: viaAccess, setupAuthorized: false, access: true });
    if (usesAccess(env)) throw new AuthError(401, 'Connexion Cloudflare Access requise.');
    const current = await account(env);
    const token = current ? await hasSession(request, env) : null;
    return Response.json({ configured: !!current, email: token ? current?.email : null, setupAuthorized: !current && await hasSetup(request, env), access: false });
  }
  if (usesAccess(env) && !path.endsWith('/logout') && !path.endsWith('/logout-all')) {
    throw new AuthError(403, 'Connexion Cloudflare Access requise.');
  }
  if (path === '/api/admin/auth/authorize' && request.method === 'POST') {
    // Existing administrator can unlock only the first account setup for 15 min.
    if (await role(request, env) !== 'admin') throw new AuthError(403, 'Administrateur requis.');
    if (await account(env)) throw new AuthError(409, 'Le compte administrateur existe déjà.');
    const token = randomBytes(32).toString('hex');
    await env.DB.batch([
      env.DB.prepare('DELETE FROM admin_setup_sessions WHERE expires_at<=?').bind(Date.now()),
      env.DB.prepare('INSERT INTO admin_setup_sessions VALUES(?,?)').bind(digest(token), Date.now() + 900_000),
    ]);
    return Response.json({ authorized: true }, { headers: { 'Set-Cookie': cookie(setupName, token, 900) } });
  }
  if (request.method !== 'POST') throw new AuthError(404, 'Route inconnue.');
  requireSameOrigin(request, env.PUBLIC_ORIGIN);
  if (path === '/api/admin/auth/activity') {
    if (!await hasSession(request, env, true)) throw new AuthError(401, 'Connexion requise.');
    return new Response(null, { status: 204 });
  }
  if (path === '/api/admin/auth/setup') {
    if (!await hasSetup(request, env)) throw new AuthError(401, 'Autorisez d’abord la création du compte.');
    if (await account(env)) throw new AuthError(409, 'Le compte administrateur existe déjà.');
    const value = await input(request);
    const salt = randomBytes(32).toString('hex');
    const hash = (await hashPassword(value.password, salt)).toString('hex');
    const created = await env.DB.prepare('INSERT INTO admin_account VALUES(1,?,?,?,?) ON CONFLICT(id) DO NOTHING').bind(value.email, hash, salt, new Date().toISOString()).run();
    if (!created.meta.changes) throw new AuthError(409, 'Le compte administrateur existe déjà.');
    await env.DB.prepare('DELETE FROM admin_setup_sessions').run();
    const result = await issueSession(env, value.email);
    result.headers.append('Set-Cookie', cookie(setupName, '', 0));
    return result;
  }
  if (path === '/api/admin/auth/login') {
    await limitLogin(request, env);
    const value = await input(request); const current = await account(env);
    const hash = await hashPassword(value.password, current?.password_salt ?? '0'.repeat(64));
    const equal = timingSafeEqual(hash, Buffer.from(current?.password_hash ?? '0'.repeat(64), 'hex'));
    if (!current || value.email !== current.email || !equal) throw new AuthError(401, 'E-mail ou mot de passe incorrect.');
    return issueSession(env, current.email);
  }
  if (path === '/api/admin/auth/logout' || path === '/api/admin/auth/logout-all') {
    const token = await hasSession(request, env);
    if (path.endsWith('logout-all') && !token && !await accessEmail(request, env)) throw new AuthError(401, 'Connexion requise.');
    if (path.endsWith('logout-all')) await env.DB.prepare('DELETE FROM admin_sessions').run();
    else if (token) await env.DB.prepare('DELETE FROM admin_sessions WHERE token_hash=?').bind(digest(token)).run();
    return Response.json({ loggedOut: true }, { headers: { 'Set-Cookie': cookie(sessionName, '', 0) } });
  }
  throw new AuthError(404, 'Route inconnue.');
}
