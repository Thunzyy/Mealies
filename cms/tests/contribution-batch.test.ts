import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations } from './migrations';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import worker, { type Env } from '../src/worker';

test('the app can send a recipe’s missing foods and utensils in one rate-limited request', async () => {
  const runtime = new Miniflare(convertV4MiniflareOptions({ modules:true, script:'export default{fetch(){return new Response("fixture")}}', compatibilityDate:'2026-10-29', d1Databases:['DB'], r2Buckets:['IMAGES'] }));
  try {
    const bindings = await runtime.getBindings<Env>(); const db = bindings.DB;
    await applyMigrations(db);
    await db.prepare("INSERT INTO contributions(id,kind,name,normalized_name,tool_name_key,language,status,created_at) VALUES(7,'tool','Mandoline','mandoline','mandoline','fr','rejected','old')").run();
    let hits = 0;
    const env = { ...bindings, ADMIN_TOKEN:'a'.repeat(64), AUTOMATION_TOKEN:'b'.repeat(64),
      CONTRIBUTION_LIMIT:{ limit: async () => ({ success: ++hits <= 5 }) }, AUTH_LIMIT:{ limit: async () => ({ success: true }) } };
    type Payload = { items?: { name: string; kind: string; email?: string }[]; name?: string; language: string; consent: boolean };
    const send = (payload: Payload) => worker.fetch(new Request('https://local.test/api/contributions', { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify(payload) }), env);
    const items = [
      { name:'Sarrasin', kind:'food' }, { name:'sarrasin ', kind:'food' }, { name:'Cardamome', kind:'food' },
      { name:'Poêle à crêpes', kind:'tool' }, { name:'Mandoline', kind:'tool' },
    ];
    const reply = await send({ items, language:'fr', consent:true });
    assert.equal(reply.status, 202, await reply.clone().text());
    assert.deepEqual(await reply.json(), { accepted:true });
    assert.equal(hits, 1, 'a whole batch costs one rate-limit hit');
    const rows = (await db.prepare('SELECT kind,name,status FROM contributions ORDER BY id').all<{ kind:string; name:string; status:string }>()).results;
    assert.deepEqual(rows.map(row => `${row.kind}:${row.name}:${row.status}`), [
      'tool:Mandoline:rejected', 'food:Sarrasin:pending', 'food:Cardamome:pending', 'tool:Poêle à crêpes:pending',
    ], 'duplicates collapse and a closed utensil request is skipped without failing the batch');
    assert.equal((await send({ items, language:'fr', consent:true })).status, 202, 'resending is idempotent');
    assert.equal((await db.prepare('SELECT count(*) n FROM contributions').first<{ n:number }>())?.n, 4);

    for (const invalid of [
      { items, language:'fr', consent:false },
      { items:[], language:'fr', consent:true },
      { items: Array.from({ length: 41 }, (_, index) => ({ name:`Aliment ${index}`, kind:'food' })), language:'fr', consent:true },
      { items:[{ name:'<script>', kind:'food' }], language:'fr', consent:true },
      { items:[{ name:'Sel', kind:'food', email:'someone@example.test' }], language:'fr', consent:true },
    ]) { hits = 0; assert.equal((await send(invalid)).status, 400); }
    assert.equal((await send({ name:'Quinoa', language:'fr', consent:true })).status, 202, 'single proposals still work');
    hits = 5;
    assert.equal((await send({ items:[{ name:'Kasha', kind:'food' }], language:'fr', consent:true })).status, 429);
  } finally { await runtime.dispose(); }
});
