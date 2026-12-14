import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations } from './migrations';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { generationRoutes, getSettings } from '../src/generation';
import { z } from 'zod';
const claimSchema=z.object({job:z.object({id:z.string().uuid(),lease_token:z.string().uuid()}).nullable()});

test('relay atomically claims once, hides leases, rejects stale completion and stops after cancellation or expiry', async()=>{
  const runtime=new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default { fetch() { return new Response("test"); } }',d1Databases:['DB'],compatibilityDate:'2026-10-29'}));
  try{
    const db=await runtime.getD1Database('DB');
    await applyMigrations(db);
    const call=(path:string,value?:Parameters<typeof JSON.stringify>[0],actor:'admin'|'automation'='automation',method=value?'POST':'GET')=>{
      const options:RequestInit={method};if(value)options.body=JSON.stringify(value);
      return generationRoutes(new Request('http://local/api/admin/'+path,options),db,actor,{localExecutor:false});
    };
    for(const id of ['lemon-wedges','sugar']){
      await db.prepare('INSERT INTO entries VALUES(?,1,?,?)').bind(id,JSON.stringify({id,kind:'food',status:'draft',translations:{fr:{label:id,aliases:[]}},image:null}),new Date().toISOString()).run();
      assert.equal((await call('generations',{entryId:id,expectedRevision:1},'admin'))?.status,201);
    }
    assert.equal((await call('generations/claim',{},'admin'))?.status,403);
    const initial=await getSettings(db);
    assert.equal((await call('settings',{revision:0,settings:{...initial.settings,automaticGeneration:false}},'admin','PUT'))?.status,200);
    assert.equal(claimSchema.parse(await (await call('generations/claim',{}))!.json()).job,null);
    assert.equal((await call('settings',{revision:1,settings:initial.settings},'admin','PUT'))?.status,200);
    const claims=await Promise.all(Array.from({length:6},async()=>claimSchema.parse(await (await call('generations/claim',{}))!.json())));
    assert.equal(claims.filter(item=>item.job).length,1);
    const job=claims.find(item=>item.job)!.job!;
    const raw=await (await call('generations',undefined,'admin'))!.text();
    const state=z.object({relay:z.object({connected:z.boolean()})}).parse(JSON.parse(raw));
    assert.equal(state.relay.connected,true);assert.equal(raw.includes(job.lease_token),false);
    assert.equal((await call('generations/'+job.id,{action:'heartbeat',leaseToken:crypto.randomUUID()},'automation','PATCH'))?.status,409);
    assert.equal((await call('generations/'+job.id,{action:'heartbeat',leaseToken:job.lease_token},'automation','PATCH'))?.status,200);
    const image={hash:'a'.repeat(64),provenance:'ai',source:'Codex',license:'generated'};
    await db.prepare('INSERT INTO media(hash,width,height,size,created_at,uploaded) VALUES(?,32,32,100,?,1)').bind(image.hash,new Date().toISOString()).run();
    assert.equal((await call('generations/'+job.id,{action:'complete',image},'admin','PATCH'))?.status,409);
    assert.equal((await call('generations/'+job.id,{action:'complete',image,leaseToken:job.lease_token},'automation','PATCH'))?.status,200);
    const next=claimSchema.parse(await (await call('generations/claim',{}))!.json());assert.ok(next.job);
    await db.prepare('UPDATE generation_jobs SET lease_expires_at=? WHERE id=?').bind('2020-01-01T00:00:00Z',next.job.id).run();
    assert.equal((await call('generations/'+next.job.id,{action:'complete',image,leaseToken:next.job.lease_token},'automation','PATCH'))?.status,409);
    assert.equal(claimSchema.parse(await (await call('generations/claim',{}))!.json()).job,null);
    assert.equal((await db.prepare('SELECT run_state FROM generation_jobs WHERE id=?').bind(next.job.id).first<{run_state:string}>())?.run_state,'failed');
    assert.equal((await call('generations/'+next.job.id,{action:'cancel'},'admin','PATCH'))?.status,200);
    assert.equal((await call('generations/'+next.job.id,{action:'heartbeat',leaseToken:next.job.lease_token},'automation','PATCH'))?.status,409);
  }finally{await runtime.dispose();}
});
