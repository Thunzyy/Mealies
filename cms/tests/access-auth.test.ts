import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations } from './migrations';
import { generateKeyPairSync, createSign, type KeyObject } from 'node:crypto';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { authRoutes, role, AuthError } from '../src/auth';

const team = 'https://team.cloudflareaccess.test';
const aud = 'f'.repeat(64);
const owner = 'owner@example.test';
const pair = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
const trusted = pair(); const foreign = pair();
const b64 = (value: string | Buffer) => Buffer.from(value).toString('base64url');
type Claims = { aud: string[]; email?: string; iss: string; iat: number; nbf: number; exp: number; type: string; common_name?: string };
function sign(claims: Claims, key: KeyObject = trusted.privateKey, header = { alg: 'RS256', kid: 'k1', typ: 'JWT' }) {
  const body = `${b64(JSON.stringify(header))}.${b64(JSON.stringify(claims))}`;
  return `${body}.${createSign('RSA-SHA256').update(body).sign(key).toString('base64url')}`;
}
const now = () => Math.floor(Date.now() / 1000);
const valid = () => ({ aud: [aud], email: 'Owner@Example.test', iss: team, iat: now() - 5, nbf: now() - 5, exp: now() + 600, type: 'app' });

test('a Cloudflare Access identity for the owner replaces the CMS password, and nothing else does', async () => {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules:true, script:'export default{fetch(){return new Response("test")}}', d1Databases:['DB'], compatibilityDate:'2026-10-29' }));
  const realFetch = globalThis.fetch; let certFetches = 0;
  // SAFETY: the stub only answers the certs URL, asserted below, which is the single fetch auth.ts makes.
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    assert.equal(String(input), `${team}/cdn-cgi/access/certs`, 'keys come only from the configured team domain');
    certFetches++;
    return Response.json({ keys: [{ ...trusted.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] });
  }) as typeof fetch;
  try {
    const db = await runtime.getD1Database('DB');
    await applyMigrations(db, ['0006_admin_auth.sql']);
    const origin = 'https://catalogue.example.org';
    const env = { DB:db, ADMIN_TOKEN:'a'.repeat(64), AUTOMATION_TOKEN:'b'.repeat(64), AUTH_LIMIT:{limit:async()=>({success:true})}, PUBLIC_ORIGIN:origin,
      ACCESS_TEAM_DOMAIN:team, ACCESS_AUD:aud, ACCESS_ADMIN_EMAIL:owner };
    const rejected = (status:number) => (error:Error) => error instanceof AuthError && error.status === status;
    const asAdmin = (headers: Record<string,string>, method = 'GET', environment: Parameters<typeof role>[1] = env) =>
      role(new Request('http://127.0.0.1:8787/api/admin/entries', { method, headers }), environment);

    assert.equal(await asAdmin({ 'Cf-Access-Jwt-Assertion': sign(valid()) }), 'admin');
    // Bypassed paths such as /media carry only the cookie, not the injected header.
    assert.equal(await asAdmin({ Cookie: `other=1; CF_Authorization=${sign(valid())}` }), 'admin');
    assert.equal(certFetches, 1, 'signing keys are cached');

    for (const [label, token] of [
      ['other email', sign({ ...valid(), email: 'family@example.test' })],
      ['other application', sign({ ...valid(), aud: ['0'.repeat(64)] })],
      ['other team', sign({ ...valid(), iss: 'https://evil.cloudflareaccess.test' })],
      ['expired', sign({ ...valid(), exp: now() - 120 })],
      ['not yet valid', sign({ ...valid(), nbf: now() + 600 })],
      ['forged signature', sign(valid(), foreign.privateKey)],
      ['unsigned', `${b64(JSON.stringify({ alg: 'none', kid: 'k1' }))}.${b64(JSON.stringify(valid()))}.`],
      ['service token without email', sign({ ...valid(), email: undefined, common_name: 'relay.access' })],
      ['garbage', 'not-a-jwt'],
    ] as const) await assert.rejects(asAdmin({ 'Cf-Access-Jwt-Assertion': token }), rejected(401), label);

    await assert.rejects(asAdmin({ 'Cf-Access-Jwt-Assertion': sign(valid()) }, 'POST'), rejected(403), 'ambient credentials keep the origin check');
    assert.equal(await asAdmin({ 'Cf-Access-Jwt-Assertion': sign(valid()), Origin: origin }, 'POST'), 'admin');
    const { ACCESS_AUD: _, ...disabled } = env;
    await assert.rejects(asAdmin({ 'Cf-Access-Jwt-Assertion': sign(valid()) }, 'GET', disabled), rejected(401), 'off unless configured');
    assert.equal(await asAdmin({ Authorization: `Bearer ${env.AUTOMATION_TOKEN}` }), 'automation', 'relay bearer still wins');

    const status = await authRoutes(new Request(`${origin}/api/admin/auth/status`, { headers: { 'Cf-Access-Jwt-Assertion': sign(valid()) } }), env);
    assert.deepEqual(await status!.json(), { configured: true, email: owner, setupAuthorized: false, access: true });
    for (const settings of [env, disabled]) {
      await assert.rejects(authRoutes(new Request(`${origin}/api/admin/auth/status`), settings), rejected(401));
      for (const action of ['authorize', 'setup', 'login', 'activity']) {
        await assert.rejects(authRoutes(new Request(`${origin}/api/admin/auth/${action}`, {
          method: 'POST', headers: { Origin: origin, Authorization: `Bearer ${env.ADMIN_TOKEN}` },
        }), settings), rejected(403));
      }
    }
  } finally { globalThis.fetch = realFetch; await runtime.dispose(); }
});
