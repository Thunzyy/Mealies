import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations } from './migrations';
import { createHash } from 'node:crypto';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { authRoutes, role, AuthError } from '../src/auth';
import { z } from 'zod';
const statusSchema = z.object({email:z.string().nullable(),setupAuthorized:z.boolean()});

test('admin setup is exclusive; password login issues revocable persistent cookies and blocks cross-site writes', async () => {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules:true, script:'export default{fetch(){return new Response("test")}}', d1Databases:['DB'], compatibilityDate:'2026-10-29' }));
  try {
    const db = await runtime.getD1Database('DB');
    await applyMigrations(db, ['0006_admin_auth.sql', '0019_admin_session_activity.sql']);
    let edgeAllowed = true;
    const env = { DB:db, ADMIN_TOKEN:'a'.repeat(64), AUTOMATION_TOKEN:'b'.repeat(64), AUTH_LIMIT:{limit:async()=>({success:edgeAllowed})} };
    const origin = 'https://cms.test';
    // The owner explicitly allows short passwords; exercise the lower bound.
    const value = {email:'Admin@example.test',password:'x'};
    const call = (action:string, body?:Parameters<typeof JSON.stringify>[0], cookie='', bearer='', requestOrigin=origin) => {
      const headers = new Headers({Origin:requestOrigin,'Content-Type':'application/json',Cookie:cookie});
      if (bearer) headers.set('Authorization', `Bearer ${bearer}`);
      return authRoutes(new Request(`${origin}/api/admin/auth/${action}`,{method:body ? 'POST':'GET',headers,body:body ? JSON.stringify(body):undefined}),env);
    };
    const rejected = (status:number) => (error:Error) => error instanceof AuthError && error.status === status;
    assert.deepEqual(await (await call('status'))!.json(),{configured:false,email:null,setupAuthorized:false,access:false});
    await assert.rejects(call('setup',value),rejected(401));
    await assert.rejects(call('authorize',{},'',env.AUTOMATION_TOKEN),rejected(403));
    const authorization = await call('authorize',{},'',env.ADMIN_TOKEN);
    const setupCookie = authorization!.headers.get('Set-Cookie')!.split(';')[0];
    assert.equal(statusSchema.parse(await (await call('status',undefined,setupCookie))!.json()).setupAuthorized,true);
    await assert.rejects(call('setup',{...value,password:''},setupCookie),z.ZodError);
    await assert.rejects(call('setup',value,setupCookie,'','https://evil.test'),rejected(403));
    const attempts = await Promise.allSettled([call('setup',value,setupCookie),call('setup',value,setupCookie)]);
    assert.equal(attempts.filter(item=>item.status==='fulfilled').length,1,'only one first account wins');
    const setup = attempts.find(item=>item.status==='fulfilled'); assert.ok(setup?.status==='fulfilled');
    const header = setup.value!.headers.getSetCookie().find(cookie=>cookie.startsWith('__Host-mealie_admin='))!;
    for (const flag of ['HttpOnly','Secure','SameSite=Strict','Path=/','Max-Age=43200']) assert.ok(header.includes(flag));
    let cookie = header.split(';')[0];
    const stored = await db.prepare('SELECT * FROM admin_account').first<{password_hash:string;password_salt:string;email:string}>();
    assert.ok(stored); assert.equal(stored.email,'admin@example.test'); assert.notEqual(stored.password_hash,value.password);
    const sessionRow = await db.prepare('SELECT token_hash FROM admin_sessions').first<{token_hash:string}>();
    assert.notEqual(sessionRow!.token_hash,cookie.split('=')[1],'store only session token digest');
    const status = await call('status',undefined,cookie);
    assert.equal(statusSchema.parse(await status!.json()).email,'admin@example.test');
    assert.equal(status!.headers.get('Set-Cookie'),null,'restore cannot extend the absolute lifetime');
    assert.equal(await role(new Request(`${origin}/api/admin/entries`,{headers:{Cookie:cookie}}),env),'admin');
    await assert.rejects(role(new Request(`${origin}/api/admin/publish`,{method:'POST',headers:{Cookie:cookie}}),env),rejected(403));
    assert.equal(await role(new Request(`${origin}/api/admin/publish`,{method:'POST',headers:{Cookie:cookie,Origin:origin}}),env),'admin');
    const access = { ...env, ACCESS_TEAM_DOMAIN: 'https://team.cloudflareaccess.test', ACCESS_AUD: 'aud', ACCESS_ADMIN_EMAIL: 'owner@example.test' };
    await assert.rejects(role(new Request(`${origin}/api/admin/entries`,{headers:{Cookie:cookie}}),access),rejected(401));
    await assert.rejects(call('activity',{},cookie,'','https://other.test'),rejected(403));
    const recent = Date.now() - 29 * 60_000;
    await db.prepare('UPDATE admin_sessions SET last_seen_at=?').bind(recent).run();
    const seen = () => db.prepare('SELECT last_seen_at FROM admin_sessions').first<number>('last_seen_at');
    await call('status',undefined,cookie);
    assert.equal(await seen(), recent, 'polling does not renew idle time');
    assert.equal((await call('activity',{},cookie))!.status,204);
    assert.ok((await seen())! > recent);
    await assert.rejects(call('authorize',{},'',env.ADMIN_TOKEN),rejected(409));
    await call('logout',{},cookie);
    assert.equal(statusSchema.parse(await (await call('status',undefined,cookie))!.json()).email,null);
    await assert.rejects(call('login',{...value,password:'incorrect synthetic password'}),rejected(401));
    await assert.rejects(call('login',{...value,email:'unknown@example.test'}),rejected(401));
    const login = await call('login',value); cookie=login!.headers.get('Set-Cookie')!.split(';')[0];
    const other = (await call('login',value))!.headers.get('Set-Cookie')!.split(';')[0];
    await db.prepare('UPDATE admin_sessions SET last_seen_at=? WHERE token_hash=?')
      .bind(Date.now()-30*60_000,createHash('sha256').update(other.split('=')[1]).digest('hex')).run();
    await assert.rejects(call('activity',{},other),rejected(401));
    assert.equal(statusSchema.parse(await (await call('status',undefined,other))!.json()).email,null);
    const active = (await call('login',value))!.headers.get('Set-Cookie')!.split(';')[0];
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM admin_sessions').first('n'),2);
    await db.prepare("UPDATE admin_sessions SET created_at='2000-01-01T00:00:00Z' WHERE token_hash=?")
      .bind(createHash('sha256').update(cookie.split('=')[1]).digest('hex')).run();
    await assert.rejects(role(new Request(`${origin}/api/admin/entries`,{headers:{Cookie:cookie}}),env),rejected(401));
    await assert.rejects(call('activity',{},cookie),rejected(401));
    await assert.rejects(call('logout-all',{},cookie),rejected(401));
    cookie=(await call('login',value))!.headers.get('Set-Cookie')!.split(';')[0];
    await call('logout-all',{},cookie);
    for (const revoked of [cookie,active,other]) assert.equal(statusSchema.parse(await (await call('status',undefined,revoked))!.json()).email,null);
    edgeAllowed=false; await assert.rejects(call('login',value),rejected(429)); edgeAllowed=true;
    await db.prepare('UPDATE admin_login_limit SET window=?,attempts=20').bind(Math.floor(Date.now()/60000)).run();
    await assert.rejects(call('login',value),rejected(429));
    assert.equal(await role(new Request(`${origin}/api/admin/generations/claim`,{method:'POST',headers:{Authorization:`Bearer ${env.AUTOMATION_TOKEN}`}}),env),'automation');
    assert.equal(await role(new Request(`${origin}/api/admin/entries`,{headers:{Authorization:`Bearer ${env.ADMIN_TOKEN}`}}),env),'admin');
  } finally { await runtime.dispose(); }
});

test('behind a tunnel, cookie writes are checked against the configured public origin', async () => {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules:true, script:'export default{fetch(){return new Response("test")}}', d1Databases:['DB'], compatibilityDate:'2026-10-29' }));
  try {
    const db = await runtime.getD1Database('DB');
    await applyMigrations(db, ['0006_admin_auth.sql']);
    const token = 'c'.repeat(64);
    await db.prepare("INSERT INTO admin_sessions(token_hash,created_at) VALUES(?,?)").bind(createHash('sha256').update(token).digest('hex'), new Date().toISOString()).run();
    await applyMigrations(db, ['0019_admin_session_activity.sql']);
    const env = { DB:db, ADMIN_TOKEN:'a'.repeat(64), AUTH_LIMIT:{limit:async()=>({success:true})}, PUBLIC_ORIGIN:'https://catalogue.example.org' };
    const write = (origin:string) => role(new Request('http://127.0.0.1:8787/api/admin/publish',{method:'POST',headers:{Cookie:`__Host-mealie_admin=${token}`,Origin:origin}}),env);
    await assert.rejects(write(env.PUBLIC_ORIGIN), (error:Error)=>error instanceof AuthError && error.status===401, 'legacy sessions require fresh login');
    await db.prepare('UPDATE admin_sessions SET last_seen_at=?').bind(Date.now()).run();
    assert.equal(await write('https://catalogue.example.org'),'admin');
    await assert.rejects(write('http://127.0.0.1:8787'),(error:Error)=>error instanceof AuthError && error.status===403);
  } finally { await runtime.dispose(); }
});
