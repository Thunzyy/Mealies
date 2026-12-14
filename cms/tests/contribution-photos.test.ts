import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations } from './migrations';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { PNG } from 'pngjs';
import worker, { type Env } from '../src/worker';
import { z } from 'zod';
import { sha256 } from '../src/images';

async function setup() {
  const runtime=new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default{fetch(){return new Response("fixture")}}',compatibilityDate:'2026-10-29',d1Databases:['DB'],r2Buckets:['IMAGES']}));
  const bindings=await runtime.getBindings<Env>(), db=bindings.DB;
  await applyMigrations(db);
  let allowed=true;
  const env={...bindings,ADMIN_TOKEN:'a'.repeat(64),AUTOMATION_TOKEN:'b'.repeat(64),CONTRIBUTION_LIMIT:{limit:async()=>({success:allowed})},AUTH_LIMIT:{limit:async()=>({success:allowed})}};
  const call=(path:string,method='GET',payload?:FormData|string,token?:string)=>{
    const headers=new Headers();
    if(token)headers.set('Authorization','Bearer '+token);
    if(payload && !(payload instanceof FormData))headers.set('Content-Type','application/json');
    const options:RequestInit={method,headers};
    if(payload)options.body=payload;
    return worker.fetch(new Request('https://local.test'+path,options),env);
  };
  const photo=(name='Instrument Test',bytes=png(),lang='fr')=>call('/api/contributions/photo','POST',form(name,bytes,lang));
  const list=async()=>z.object({items:z.array(z.object({id:z.number(),kind:z.string(),name:z.string(),status:z.string(),photo_hash:z.string().nullable(),photo_status:z.string().nullable()}))}).parse(await(await call('/api/admin/contributions','GET',undefined,env.ADMIN_TOKEN)).json()).items;
  const patch=(id:number,status:string)=>call('/api/admin/contributions/'+id,'PATCH',JSON.stringify({status}),env.ADMIN_TOKEN);
  const save=(id:string,revision:number,hash:string,contributionId?:number,lang='fr',name='Instrument Test')=>
    call('/api/admin/entries/'+id,'PUT',JSON.stringify({contributionId,expectedRevision:revision,entry:{id,kind:'tool',status:'draft',translations:{[lang]:{label:name,aliases:[]}},image:{hash,provenance:'photo',source:'Contribution mobile',license:'Autorisation de diffusion dans le catalogue'}}}),env.ADMIN_TOKEN);
  return {runtime,db,env,call,photo,list,patch,save,block:()=>{allowed=false;}};
}
function png(color=1,width=32,rgb=false) {
  const image=new PNG({width,height:32});image.data.fill(255);image.data[0]=color;
  return PNG.sync.write(image,{colorType:rgb?2:6});
}
function form(name:string,bytes:Buffer,language='fr') {
  const data=new FormData();
  for(const [k,v] of Object.entries({kind:'tool',name,language,consent:'true'}))data.append(k,v);
  data.append('image',new Blob([new Uint8Array(bytes)],{type:'image/png'}),'private-filename.png');
  return data;
}

test('photos stay private until reviewed and published; anonymous duplicates, model and manual saves cannot bypass moderation',async()=>{
  const s=await setup();try{
    const bytes=png(1,32,true);
    assert.equal((await s.photo('Instrument Test',bytes)).status,202);
    assert.equal((await s.photo('Instrument Test',bytes)).status,202);
    const replacement=await s.photo('Instrument Test',png(2));
    assert.equal(replacement.status,409);assert.equal(z.object({code:z.string()}).parse(await replacement.json()).code,'photo_pending');
    const [row]=await s.list();assert.equal(row.status,'pending');assert.equal(row.photo_status,'pending');assert.ok(row.photo_hash);
    const preview='/api/admin/contributions/'+row.id+'/photo';
    assert.equal((await s.call(preview)).status,401);assert.equal((await s.call(preview,'GET',undefined,s.env.AUTOMATION_TOKEN)).status,403);
    const shown=await s.call(preview,'GET',undefined,s.env.ADMIN_TOKEN);assert.equal(shown.status,200);assert.equal(shown.headers.get('Cache-Control'),'no-store');
    assert.equal(await sha256(new Uint8Array(await shown.arrayBuffer())),row.photo_hash);
    assert.equal((await s.call('/media/'+row.photo_hash+'.png')).status,401);
    assert.equal((await s.patch(row.id,'resolved')).status,409);
    await s.call('/api/admin/contribution-batches','POST','{}',s.env.ADMIN_TOKEN);
    const batch=z.object({batch:z.object({status:z.string()}),counts:z.object({review:z.number()})}).parse(await(await s.call('/api/admin/contribution-batches','GET',undefined,s.env.ADMIN_TOKEN)).json());
    assert.equal(batch.batch.status,'completed');assert.equal(batch.counts.review,1);
    assert.deepEqual(await(await s.call('/api/admin/contribution-batches/claim','POST','{"models":[]}',s.env.AUTOMATION_TOKEN)).json(),{job:null});
    assert.equal((await s.save('fixture-tool',0,'a'.repeat(64),row.id)).status,409);
    assert.equal((await s.save('other-illustrated',0,'b'.repeat(64))).status,200);
    assert.equal((await s.list())[0].status,'pending');
    assert.equal((await s.save('other-illustrated',1,row.photo_hash,row.id)).status,409);
    assert.equal((await s.save('fixture-tool',0,row.photo_hash,row.id)).status,200);
    const approved=(await s.list())[0];assert.equal(approved.status,'resolved');assert.equal(approved.photo_status,'adopted');assert.equal(approved.photo_hash,null);
    assert.equal((await s.call(preview,'GET',undefined,s.env.ADMIN_TOKEN)).status,404);
    assert.equal((await s.call('/media/'+row.photo_hash+'.png')).status,401);
    assert.equal((await s.call('/media/'+row.photo_hash+'.png','GET',undefined,s.env.ADMIN_TOKEN)).status,200);
    assert.equal((await s.db.prepare("SELECT COUNT(*) AS n FROM media WHERE hash LIKE 'proposal-%'").first<{n:number}>())?.n,0);
    const entry={id:'fixture-tool',kind:'tool',status:'ready',translations:{fr:{label:'Instrument Test',aliases:[]},de:{label:'Testgerät',aliases:['Gerät Test']}},image:{hash:row.photo_hash,provenance:'photo',source:'Contribution mobile',license:'Autorisation de diffusion dans le catalogue'}};
    // Saving the reviewed entry as ready publishes it.
    const published=await s.call('/api/admin/entries/fixture-tool','PUT',JSON.stringify({entry,expectedRevision:1}),s.env.ADMIN_TOKEN);
    assert.equal(published.status,200);assert.equal(z.object({published:z.boolean()}).parse(await published.json()).published,true);
    assert.equal((await s.call('/media/'+row.photo_hash+'.png')).status,200);
    const known=await s.photo('GERAT–TEST',bytes,'de');assert.equal(known.status,409);
    assert.equal(z.object({code:z.string()}).parse(await known.json()).code,'already_illustrated');
  }finally{await s.runtime.dispose();}
});

test('utensil variants reuse the historical ID, private photo and batch references without changing foods',async()=>{
  const s=await setup();try{
    const text=(name:string,kind='tool')=>s.call('/api/contributions','POST',JSON.stringify({kind,name,language:'fr',consent:true}));
    const backfill=(token?:string)=>s.call('/api/admin/contributions/index-tool-names','POST','{}',token);
    await s.db.batch([
      s.db.prepare("INSERT INTO contributions(id,kind,name,normalized_name,language,created_at) VALUES(42,'tool','Presse-spéciale','presse-spéciale','fr','old')"),
      s.db.prepare("INSERT INTO contribution_batches(id,model,effort,created_at) VALUES('batch','','medium','old')"),
      s.db.prepare("INSERT INTO contribution_batch_items(batch_id,contribution_id,status) VALUES('batch',42,'review')"),
    ]);
    assert.equal((await text('Presse speciale')).status,503);
    assert.equal((await backfill()).status,401);
    assert.equal((await backfill(s.env.AUTOMATION_TOKEN)).status,403);
    assert.deepEqual(await(await backfill(s.env.ADMIN_TOKEN)).json(),{indexed:1});
    assert.deepEqual(await(await backfill(s.env.ADMIN_TOKEN)).json(),{indexed:0});
    const uploads=await Promise.all([text('presse  SPECIALE'),s.photo('PRESSE–SPECIALE')]);
    assert.deepEqual(uploads.map(reply=>reply.status),[202,202]);
    const [row]=await s.list();assert.equal(row.id,42);assert.equal(row.name,'Presse-spéciale');assert.ok(row.photo_hash);
    assert.equal((await s.list()).length,1);
    // An older installation can already contain both spellings. Preserve
    // the exact historical name and decline any ambiguous folded-only match.
    await s.db.prepare("INSERT INTO contributions(id,kind,name,normalized_name,language,created_at) VALUES(8,'tool','Presse spéciale','presse spéciale','fr','old')").run();
    assert.deepEqual(await(await backfill(s.env.ADMIN_TOKEN)).json(),{indexed:1});
    assert.equal((await s.photo('presse-spéciale',png(9))).status,409);
    assert.equal((await s.save('special-press',0,row.photo_hash,42,'fr','Presse spéciale')).status,200);
    assert.equal((await text('PRESSE SPECIALE')).status,409);
    const pending=await text('Râpe–fine spéciale');assert.equal(pending.status,202);
    await s.save('fine-grater',0,'c'.repeat(64),undefined,'fr','Rape fine speciale');
    assert.equal((await s.db.prepare("SELECT status FROM contributions WHERE name='Râpe–fine spéciale'").first<{status:string}>())?.status,'resolved');
    assert.deepEqual(await s.db.prepare("SELECT contribution_id FROM contribution_batch_items WHERE batch_id='batch'").first(),{contribution_id:42});
    assert.deepEqual(await s.db.prepare("SELECT id,status,entry_id AS entry FROM contributions WHERE id=42").first(),{id:42,status:'resolved',entry:'special-press'});
    await text('Presse-spéciale','food'); await text('Presse speciale','food');
    assert.equal((await s.list()).length,5);
    assert.equal((await s.db.prepare('SELECT entry_id FROM contributions WHERE id=8').first<{entry_id:string}>())?.entry_id,'special-press');
    assert.deepEqual((await s.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
  }finally{await s.runtime.dispose();}
});

test('an exact rejected utensil name cannot be submitted to a different pending historical ID',async()=>{
  const s=await setup();try{
    await s.db.prepare(`INSERT INTO contributions(id,kind,name,normalized_name,language,status,created_at) VALUES
      (41,'tool','Presse spéciale','presse spéciale','fr','pending','old'),
      (42,'tool','Presse-spéciale','presse-spéciale','fr','rejected','old')`).run();
    assert.deepEqual(await(await s.call('/api/admin/contributions/index-tool-names','POST','{}',s.env.ADMIN_TOKEN)).json(),{indexed:2});
    const text=(name:string)=>s.call('/api/contributions','POST',JSON.stringify({kind:'tool',name,language:'fr',consent:true}));
    for(const name of ['PRESSE-SPÉCIALE','PRESSE SPECIALE']) {
      for(const send of [text,(value:string)=>s.photo(value)]) {
        const rejected=await send(name);
        assert.equal(rejected.status,409);
        assert.equal(z.object({code:z.string()}).parse(await rejected.json()).code,'request_closed');
      }
    }
    assert.equal((await s.db.prepare('SELECT COUNT(*) AS n FROM contribution_photos').first<{n:number}>())?.n,0);
    assert.equal((await text('PRESSE SPÉCIALE')).status,202);
    assert.equal((await s.photo('Presse   spéciale')).status,202);
    assert.deepEqual((await s.db.prepare('SELECT contribution_id FROM contribution_photos').all()).results,[{contribution_id:41}]);
    assert.deepEqual((await s.db.prepare('SELECT id,status FROM contributions ORDER BY id').all()).results,[{id:41,status:'pending'},{id:42,status:'rejected'}]);
  }finally{await s.runtime.dispose();}
});

test('reject invalid submissions, enforce edge/storage limits, recover interrupted uploads, discard rejected object',async()=>{
  const s=await setup();try{
    const extra=form('Unknown tool',png());extra.append('account','fixture');assert.equal((await s.call('/api/contributions/photo','POST',extra)).status,400);
    const repeated=form('Unknown tool',png());repeated.append('name','Other');assert.equal((await s.call('/api/contributions/photo','POST',repeated)).status,400);
    const noConsent=form('Unknown tool',png());noConsent.set('consent','false');assert.equal((await s.call('/api/contributions/photo','POST',noConsent)).status,400);
    assert.equal((await s.photo('Invalid',png(1,513))).status,400);
    assert.equal((await s.photo('Bad signature',Buffer.from('<html>bad'))).status,400);
    assert.equal((await s.photo('Couteau')).status,409);
    assert.equal((await s.list()).length,0);
    await s.db.prepare("INSERT INTO usage_limits VALUES(?,'write',1000)").bind(new Date().toISOString().slice(0,10)).run();
    assert.equal((await s.photo()).status,429);
    await s.db.prepare("DELETE FROM usage_limits").run();
    assert.equal((await s.photo()).status,202);
    const [row]=await s.list();const receipt=await s.db.prepare('SELECT object_key FROM contribution_photos WHERE contribution_id=?').bind(row.id).first<{object_key:string}>();
    const path='proposals/'+receipt?.object_key+'.png';
    assert.ok(await s.env.IMAGES.head(path));
    assert.equal((await s.patch(row.id,'rejected')).status,200);
    assert.equal(await s.env.IMAGES.head(path),null);
    assert.equal((await s.list())[0].photo_hash,null);
    assert.equal((await s.call('/api/admin/contributions/'+row.id+'/photo','GET',undefined,s.env.ADMIN_TOKEN)).status,404);
    assert.equal((await s.photo()).status,409);
    assert.equal((await s.patch(row.id,'pending')).status,200);
    assert.equal((await s.photo('Instrument Test',png(9))).status,202);
    assert.notEqual((await s.list())[0].photo_hash,row.photo_hash);
    s.block();assert.equal((await s.photo('Another tool')).status,429);
  }finally{await s.runtime.dispose();}
});

test('unfinished writes cannot be rejected midflight; lost receipts are retryable and quota reservations survive cleanup failures',async()=>{
  const s=await setup();try{
    const disk=s.env.IMAGES;
    let enter=()=>{},release=()=>{};
    const entered=new Promise<void>(resolve=>{enter=resolve;});
    const gate=new Promise<void>(resolve=>{release=resolve;});
    s.env.IMAGES=new Proxy(disk,{get(_target,property){
      if(property==='put') return async (...args:Parameters<R2Bucket['put']>)=>{
        enter();await gate;
        return disk.put(...args);
      };
      throw new Error('Unexpected R2 operation while testing interrupted PUT: '+String(property));
    }});
    const uploading=s.photo();
    await entered;
    const row=(await s.list())[0];assert.equal(row.photo_status,'uploading');assert.equal(row.photo_hash,null);
    assert.equal((await s.patch(row.id,'rejected')).status,409);
    assert.equal((await s.call('/api/admin/contributions/'+row.id+'/photo','GET',undefined,s.env.ADMIN_TOKEN)).status,404);
    const simultaneous=await s.photo();assert.equal(simultaneous.status,409);
    assert.equal(z.object({code:z.string()}).parse(await simultaneous.json()).code,'upload_in_progress');
    // R2 succeeds but the Worker cannot finish its accept transaction.
    await s.db.prepare("CREATE TRIGGER lose_receipt BEFORE UPDATE OF status ON contribution_photos WHEN new.status='pending' BEGIN SELECT RAISE(ABORT,'fixture interruption'); END").run();
    release();assert.equal((await uploading).status,500);
    s.env.IMAGES=disk;
    const reserved=await s.db.prepare('SELECT object_key,size FROM contribution_photos WHERE contribution_id=?').bind(row.id).first<{object_key:string;size:number}>();
    assert.ok(reserved);const path='proposals/'+reserved.object_key+'.png';
    assert.ok(await disk.head(path));
    assert.equal((await s.db.prepare('SELECT size FROM media WHERE hash=?').bind(reserved.object_key).first<{size:number}>())?.size,reserved.size);
    await s.db.prepare('DROP TRIGGER lose_receipt').run();
    assert.equal((await s.photo()).status,202);assert.equal((await s.list())[0].photo_status,'pending');
    await s.db.prepare("UPDATE usage_limits SET used=1000 WHERE operation='write'").run();
    assert.equal((await s.patch(row.id,'rejected')).status,200);
    assert.equal((await s.list())[0].photo_hash,null);
    assert.ok(await disk.head(path));
    assert.ok(await s.db.prepare('SELECT size FROM media WHERE hash=?').bind(reserved.object_key).first());
    await s.db.prepare("UPDATE usage_limits SET used=0 WHERE operation='write'").run();
    await s.list();
    assert.equal(await disk.head(path),null);
    assert.equal(await s.db.prepare('SELECT size FROM media WHERE hash=?').bind(reserved.object_key).first(),null);
  }finally{await s.runtime.dispose();}
});

test('abandoned reservations expire, replacement requires cleanup, and the daily ceiling survives moderation and reopening',async()=>{
  const s=await setup();try{
    assert.equal((await s.photo()).status,202);
    const [row]=await s.list();
    const old=await s.db.prepare('SELECT object_key FROM contribution_photos WHERE contribution_id=?').bind(row.id).first<{object_key:string}>();
    await s.db.prepare("UPDATE contribution_photos SET status='uploading',lease_token='lost',lease_until='2000-01-01',created_at='2000-01-01'").run();
    assert.equal((await s.photo('Instrument Test',png(3))).status,202);
    assert.equal(await s.env.IMAGES.head('proposals/'+old?.object_key+'.png'),null);
    assert.equal((await s.db.prepare('SELECT received FROM contribution_photo_days').first<{received:number}>())?.received,2);
    await s.db.prepare('UPDATE contribution_photo_days SET received=40').run();
    assert.equal((await s.photo('Nouvelle proposition')).status,429);
    assert.equal((await s.photo('Instrument Test',png(3))).status,202);
    assert.equal((await s.patch(row.id,'rejected')).status,200);
    assert.equal((await s.patch(row.id,'pending')).status,200);
    assert.equal((await s.photo()).status,429);
    assert.equal((await s.list()).length,1);
  }finally{await s.runtime.dispose();}
});

test('a later photo prevents an earlier failed text-only AI job from being retried',async()=>{
  const s=await setup();try{
    assert.equal((await s.call('/api/contributions','POST',JSON.stringify({name:'Instrument Test',language:'fr',kind:'tool',consent:true}))).status,202);
    const base='/api/admin/contribution-batches';
    await s.call(base,'POST','{}',s.env.ADMIN_TOKEN);
    const claim=()=>s.call(base+'/claim','POST','{"models":[]}',s.env.AUTOMATION_TOKEN);
    const {job}=z.object({job:z.object({batch_id:z.string(),contribution_id:z.number(),lease_token:z.string()})}).parse(await(await claim()).json());
    await s.call(base+'/'+job.batch_id+'/'+job.contribution_id,'PATCH',JSON.stringify({action:'fail',leaseToken:job.lease_token,errorCode:'analysis_failed'}),s.env.AUTOMATION_TOKEN);
    assert.equal((await s.photo()).status,202);
    assert.deepEqual(await(await claim()).json(),{job:null});
    assert.equal((await s.call(base+'/'+job.batch_id,'PATCH','{"action":"retry"}',s.env.ADMIN_TOKEN)).status,409);
    assert.equal((await s.list())[0].photo_status,'pending');
    assert.equal((await s.db.prepare('SELECT status FROM contribution_batch_items').first<{status:string}>())?.status,'review');
  }finally{await s.runtime.dispose();}
});

test('a photo reopens only a resolved text request linked to a live unillustrated utensil',async()=>{
  const s=await setup();try{
    const name='Instrument Test',base='/api/admin/contribution-batches';
    await s.call('/api/contributions','POST',JSON.stringify({name,language:'fr',kind:'tool',consent:true}));
    await s.call(base,'POST','{}',s.env.ADMIN_TOKEN);
    const claim=()=>s.call(base+'/claim','POST','{"models":[]}',s.env.AUTOMATION_TOKEN);
    const {job}=z.object({job:z.object({batch_id:z.string(),contribution_id:z.number(),lease_token:z.string()})}).parse(await(await claim()).json());
    const decision={action:'create',entryId:null,kind:'tool',confidence:1,reason:'test',names:{fr:name,en:'Unillustrated tool',de:'Testgerät'}};
    await s.call(base+'/'+job.batch_id+'/'+job.contribution_id,'PATCH',JSON.stringify({action:'complete',decision,leaseToken:job.lease_token}),s.env.AUTOMATION_TOKEN);
    await claim();
    assert.equal((await s.list())[0].status,'resolved');
    assert.equal((await s.db.prepare('SELECT status FROM generation_jobs').first<{status:string}>())?.status,'pending');
    assert.equal((await s.photo()).status,202);
    const [proposed]=await s.list();
    assert.equal(proposed.id,job.contribution_id);assert.equal(proposed.status,'pending');assert.equal(proposed.photo_status,'pending');
    assert.equal((await s.db.prepare('SELECT status FROM generation_jobs').first<{status:string}>())?.status,'cancelled');
    assert.ok(proposed.photo_hash);
    assert.equal((await s.save('unillustrated-tool',1,proposed.photo_hash,proposed.id)).status,200);
    assert.equal((await s.photo()).status,409);
    await s.call('/api/contributions','POST',JSON.stringify({name:'Refus textuel',kind:'tool',language:'fr',consent:true}));
    const text=(await s.list()).find(i=>i.name==='Refus textuel');assert.ok(text);
    await s.patch(text.id,'rejected');
    assert.equal((await s.photo(text.name)).status,409);
  }finally{await s.runtime.dispose();}
});
