import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations } from './migrations';
import { Miniflare,convertV4MiniflareOptions } from 'miniflare';
import { publish, type StateRow } from '../src/publication';
import { batchRoutes, claimAnalysisItem } from '../src/batches';
import { defaultSettings,generationRoutes } from '../src/generation';
import { entrySchema, normalizeCatalogueName } from '../../shared/catalogue-contract/contract';

async function setup() {
  const runtime=new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default{fetch(){return new Response("test")}}',d1Databases:['DB'],compatibilityDate:'2026-10-29'}));
  const db=await runtime.getD1Database('DB');
  await applyMigrations(db);
  const call=async(path='',method='GET',value:Parameters<typeof JSON.stringify>[0]={},actor:'admin'|'automation'='admin')=>(await batchRoutes(new Request('http://local/api/admin/contribution-batches'+path,{method}),db,actor,async()=>JSON.stringify(value)))!;
  const add=async(name:string,language='fr',kind:'food'|'tool'='food')=>{await db.prepare('INSERT INTO contributions(name,normalized_name,language,kind,created_at) VALUES(?,?,?,?,?)').bind(name,normalizeCatalogueName(name),language,kind,new Date().toISOString()).run();};
  // SAFETY: This test reads the known JSON response produced by batchRoutes; the following assertions verify its contents.
  const claim=async()=>(await(await call('/claim','POST',{models:[{id:'gpt-6-luna',label:'GPT-6-Luna'}]},'automation')).json() as {job:any}).job;
  const finish=async(job:any,decision:Parameters<typeof JSON.stringify>[0])=>call(`/${job.batch_id}/${job.contribution_id}`,'PATCH',{action:'complete',leaseToken:job.lease_token,decision},'automation');
  const settings=async(extra:Partial<typeof defaultSettings>)=>{await db.prepare('INSERT INTO settings VALUES(1,1,?) ON CONFLICT(id) DO UPDATE SET document=excluded.document').bind(JSON.stringify({...defaultSettings,...extra})).run();};
  return {runtime,db,call,add,claim,finish,settings};
}
const create={action:'create',entryId:null,kind:'food',confidence:0.98,reason:'Ingrédient absent du catalogue.',names:{fr:'Farine',en:'Flour',de:'Mehl'}};
const link=(entryId:string)=>({...create,action:'link',entryId,reason:'Même ingrédient dans une autre langue.',names:{fr:'',en:'',de:''}});

test('idle polling only looks up the running batch, even with completed history', async () => {
  const t = await setup();
  try {
    await t.add('Sel');
    await t.call('', 'POST');
    await t.db.prepare("UPDATE contribution_batch_items SET status='review'").run();
    assert.equal(await t.claim(), null);
    assert.equal(await t.db.prepare('SELECT status FROM contribution_batches').first('status'), 'completed');
    const queries: string[] = [];
    const traced = new Proxy(t.db, {
      get(db, key) {
        if (key !== 'prepare') return Reflect.get(db, key);
        return (sql: string) => { queries.push(sql); return db.prepare(sql); };
      },
    });
    assert.equal(await claimAnalysisItem(traced, { role: 'pc', protocol: 2 }, 120000), null);
    assert.equal(queries.length, 1, queries.join('\n'));
    const plan = await t.db.prepare('EXPLAIN QUERY PLAN ' + queries[0]).all<{detail: string}>();
    assert.match(plan.results[0].detail, /SEARCH contribution_batches USING .*one_contribution_batch/);
    await t.add('Poivre');
    assert.equal((await t.call('', 'POST')).status, 201);
    assert.ok(await t.claim(), 'next poll picks up a new batch immediately');
  } finally { await t.runtime.dispose(); }
});

test('utensil requests cannot link to food or create a different kind, even for exact homonyms',async()=>{
  const t=await setup();try {
    await t.add('Poêle','fr','food');
    await t.add('Poêle','fr','tool');
    await t.add('Autre','fr','tool');
    await t.add('Encore','fr','tool');
    await t.call('','POST');
    const homonym={...create,names:{fr:'Poêle',en:'Pan',de:'Pfanne'}};
    const food=await t.claim(); assert.equal(food.kind,'food');
    await t.finish(food,homonym);
    const tool=await t.claim(); assert.equal(tool.kind,'tool'); assert.equal(tool.catalogue.length,0);
    const response=await t.finish(tool,{...homonym,kind:'tool'});
    assert.equal(response.status,200);
    const row=await t.db.prepare('SELECT document FROM entries WHERE id=?').bind('pan-'+tool.contribution_id).first<{document:string}>();
    assert.equal(JSON.parse(row!.document).kind,'tool');
    const wrongKind=await t.claim();
    assert.ok(wrongKind.catalogue.every((e:{kind:string})=>e.kind==='tool'));
    assert.deepEqual(await (await t.finish(wrongKind,link('pan'))).json(),{review:true});
    const wrongId=await t.claim();
    assert.deepEqual(await (await t.finish(wrongId,{...link('pan'),kind:'tool'})).json(),{review:true});
    assert.equal((await t.db.prepare("SELECT COUNT(*) AS count FROM contributions WHERE kind='tool' AND status='pending'").first<{count:number}>())?.count,2);
  }finally{await t.runtime.dispose();}
});

test('a batch create suggestion reuses an existing utensil despite case, accents and punctuation',async()=>{
  const t=await setup();try{
    const entry={id:'press-existing',kind:'tool',status:'draft',image:null,translations:{fr:{label:'Presse-spéciale',aliases:[]}}};
    await t.db.prepare('INSERT INTO entries(id,revision,document,updated_at) VALUES(?,1,?,?)').bind(entry.id,JSON.stringify(entry),'old').run();
    await t.add('PRESSE   SPECIALE','fr','tool');
    await t.call('','POST');
    const job=await t.claim();
    const reply=await t.finish(job,{...create,kind:'tool',names:{fr:'Presse spéciale',en:'Special press',de:'Spezialpresse'}});
    assert.equal(reply.status,200);
    assert.deepEqual(await t.db.prepare('SELECT decision, entry_id FROM contribution_batch_items WHERE contribution_id=?').bind(job.contribution_id).first(),
      {decision:'link',entry_id:entry.id});
    assert.equal((await t.db.prepare('SELECT COUNT(*) AS count FROM entries').first<{count:number}>())?.count,1);
  }finally{await t.runtime.dispose();}
});

test('bulk snapshot includes every pending page, single active batch and exclusive claims',async()=>{
  const t=await setup();try {
    for(let i=0;i<61;i++)await t.add(`Ingredient ${i}`);
    assert.equal((await t.call('','POST',{},'automation')).status,403);
    const concurrent=await Promise.all([t.call('','POST'),t.call('','POST')]);
    assert.equal(concurrent.filter(r=>r.status===201).length,1);
  // SAFETY: This test reads the known JSON response produced by batchRoutes; the following assertions verify its contents.
    const first=await(await t.call()).json() as any;assert.equal(first.counts.pending,61);assert.equal(first.items.length,50);assert.equal(first.nextCursor,50);
  // SAFETY: This test reads the known JSON response produced by batchRoutes; the following assertions verify its contents.
    const next=await(await t.call('?after=50')).json() as any;assert.equal(next.items.length,11);
    await t.add('Arrivée après lancement');
    const jobs=await Promise.all([t.claim(),t.claim(),t.claim()]);assert.equal(jobs.filter(Boolean).length,1);
    assert.equal((await t.call('/claim','POST',{models:[]})).status,403);
    const job=jobs.find(Boolean);
    assert.equal((await t.finish(job,{...create,action:'review',confidence:0.1,reason:'Nom trop vague.'})).status,200);
    const reviewed=await t.db.prepare('SELECT status FROM contributions WHERE id=?').bind(job.contribution_id).first();assert.equal(reviewed?.status,'pending');
    await t.call(`/${first.batch.id}`,'PATCH',{action:'cancel'});
    assert.equal(await t.claim(),null);
  }finally{await t.runtime.dispose();}
});

test('a variant linked to a published illustrated entry stays published and never queues a new image',async()=>{
  const t=await setup();try {
    const image={hash:'b'.repeat(64),provenance:'ai',source:'Codex',license:'Generated'};
    const onion={id:'onion',kind:'food',status:'ready',image,translations:{fr:{label:'Oignon',aliases:[]}}} as const;
    await t.db.prepare('INSERT INTO entries(id,revision,document,updated_at) VALUES(?,1,?,?)').bind(onion.id,JSON.stringify(onion),new Date().toISOString()).run();
    await t.db.prepare('INSERT INTO media(hash,width,height,size,created_at,uploaded) VALUES(?,512,512,100,?,1)').bind(image.hash,new Date().toISOString()).run();
    const state=await t.db.prepare('SELECT * FROM catalogue_state').first<StateRow>();
    await publish({DB:t.db},[entrySchema.parse(onion)],state!,'admin');
    await t.add('oignon nouveau');await t.call('','POST');
    const job=await t.claim();
    assert.equal((await t.finish(job,{...link('onion'),reason:'Variété du même ingrédient.'})).status,200);
    const saved=JSON.parse((await t.db.prepare('SELECT document FROM entries WHERE id=?').bind('onion').first<any>()).document);
    assert.equal(saved.status,'ready');assert.deepEqual(saved.translations.fr.aliases,['oignon nouveau']);assert.equal(saved.image.hash,image.hash);
    const item=await t.db.prepare('SELECT decision,image_status,entry_id FROM contribution_batch_items').first<any>();
    assert.deepEqual({...item},{decision:'link',image_status:'published',entry_id:'onion'});
    const live=await t.db.prepare('SELECT document FROM snapshots WHERE revision=2').first<{document:string}>();
    assert.deepEqual(JSON.parse(live!.document).entries[0].translations.fr.aliases,['oignon nouveau']);
    await t.claim();
    assert.equal((await t.db.prepare('SELECT COUNT(*) AS n FROM generation_jobs').first<any>()).n,0);
  }finally{await t.runtime.dispose();}
});

test('AI create/link decisions preserve multilingual identity, existing images and pending generations and publish the finished batch',async()=>{
  const t=await setup();try {
    await t.add('Farine');await t.add('Weizenmehl','de');await t.add('Flour','en');
    await t.call('','POST');
    const one=await t.claim();assert.equal((await t.finish(one,create)).status,200);
    assert.equal((await t.finish(one,create)).status,409); // duplicate completion
    const two=await t.claim(); // automatically queues flour illustration
    assert.equal(two.catalogue.length,1);assert.equal(two.catalogue[0].translations.de.label,'Mehl');
    assert.equal((await t.finish(two,link('flour'))).status,200);
    const row=await t.db.prepare('SELECT revision,document FROM entries WHERE id=?').bind('flour').first<any>();
    assert.equal(row.revision,2);assert.deepEqual(JSON.parse(row.document).translations.de.aliases,['Weizenmehl']);
    const queued=await t.db.prepare('SELECT * FROM generation_jobs').first<any>();assert.equal(queued.entry_revision,2);
    const three=await t.claim();assert.equal((await t.finish(three,create)).status,200); // even mistaken create becomes exact existing link
    assert.equal((await t.db.prepare('SELECT COUNT(*) AS n FROM entries').first<any>()).n,1);
    // An unrelated entry saved in the admin UI must stay outside the batch snapshot.
    await t.db.prepare('INSERT INTO entries VALUES(?,1,?,?)').bind('untouched',JSON.stringify({id:'untouched',kind:'tool',status:'draft',image:null,translations:{fr:{label:'Pince',aliases:[]}}}),'old').run();
    const image={hash:'a'.repeat(64),provenance:'ai',source:'Codex',license:'Generated'};
    await t.db.prepare('INSERT INTO media(hash,width,height,size,created_at,uploaded) VALUES(?,32,32,100,?,1)').bind(image.hash,new Date().toISOString()).run();
    const completed=await generationRoutes(new Request(`http://local/api/admin/generations/${queued.id}`,{method:'PATCH',body:JSON.stringify({action:'complete',image})}),t.db,'automation',{localExecutor:false});assert.equal(completed?.status,200);
    await t.claim();await t.claim(); // attaches reused image and reconciles finished batch
  // SAFETY: This test reads the known JSON response produced by batchRoutes; the following assertions verify its contents.
    const result=await(await t.call()).json() as any;
    assert.equal(result.batch.status,'completed');assert.equal(result.counts.applied,3);assert.equal(result.images.published,3);
    assert.equal((await t.db.prepare('SELECT COUNT(*) AS n FROM generation_jobs').first<any>()).n,1);
    assert.equal((await t.db.prepare('SELECT publication_revision FROM catalogue_state').first<any>()).publication_revision,1);
    assert.equal(JSON.parse((await t.db.prepare('SELECT document FROM entries').first<any>()).document).status,'ready');
    const snapshot=JSON.parse((await t.db.prepare('SELECT document FROM snapshots').first<any>()).document);
    assert.equal(snapshot.entries.length,1);
    assert.equal(snapshot.entries[0].image.hash,image.hash);
    assert.deepEqual(snapshot.entries[0].translations.de.aliases,['Weizenmehl']);
    assert.equal((await t.db.prepare('SELECT published FROM media').first<any>()).published,1);
  }finally{await t.runtime.dispose();}
});

test('ambiguous or stale decisions never consume contributions; retry is bounded and cancelled leases cannot write',async()=>{
  const t=await setup();try {
    await t.add('Nom inconnu');await t.add('Autre ingrédient');
    await t.settings({analysisModel:'gpt-6-luna'});await t.call('','POST');
    const one=await t.claim();assert.equal(one.model,'gpt-6-luna');
    await t.db.prepare('UPDATE catalogue_state SET draft_revision=draft_revision+1').run();
    assert.equal((await t.finish(one,create)).status,409);
    await t.call(`/${one.batch_id}/${one.contribution_id}`,'PATCH',{action:'fail',leaseToken:one.lease_token,errorCode:'analysis_failed'},'automation');
    await t.settings({analysisModel:''});
    assert.equal((await t.call(`/${one.batch_id}`,'PATCH',{action:'retry'})).status,200);
    // No daily analysis cap: hundreds of runs today never block the next claim.
    await t.db.batch(Array.from({length:600},(_,i)=>t.db.prepare("INSERT INTO contribution_analysis_runs(id,started_at,model) VALUES(?,?,'m')").bind(`past-${i}`,new Date().toISOString())));
    const retry=await t.claim();assert.equal(retry.model,'');
    assert.equal((await t.finish(retry,link('missing-entry'))).status,200);
    assert.equal((await t.db.prepare('SELECT status FROM contributions WHERE id=1').first<any>()).status,'pending');
    const two=await t.claim();
    await t.call(`/${one.batch_id}`,'PATCH',{action:'cancel'});
    assert.equal((await t.finish(two,create)).status,409);assert.equal((await t.db.prepare('SELECT COUNT(*) AS n FROM entries').first<any>()).n,0);
  }finally{await t.runtime.dispose();}
});

test('images have no daily cap, errors require explicit retry and expiry is respected',async()=>{
  const t=await setup();try {
    await t.add('Farine');await t.add('Tofu');await t.call('','POST');
    const one=await t.claim();await t.finish(one,create);
    const two=await t.claim();await t.finish(two,{...create,names:{fr:'Tofu',en:'Tofu',de:'Tofu'}});
  // SAFETY: This test reads the known JSON response produced by batchRoutes; the following assertions verify its contents.
    await t.claim();
    // SAFETY: batchRoutes returns the response contract asserted below.
    let state=await(await t.call()).json() as any;assert.equal(state.images.queued,2);assert.equal(state.images.waiting,undefined);
    assert.equal((await t.db.prepare('SELECT COUNT(*) AS n FROM generation_jobs').first<any>()).n,2);
  // SAFETY: This test reads the known JSON response produced by batchRoutes; the following assertions verify its contents.
    await t.db.prepare("UPDATE generation_jobs SET run_state='failed',error_code='codex_failed'").run();await t.claim();
    // SAFETY: batchRoutes returns the response contract asserted below.
    state=await(await t.call()).json() as any;assert.equal(state.batch.status,'completed');assert.equal(state.images.failed,2);
    await t.call(`/${one.batch_id}`,'PATCH',{action:'retry'});assert.equal((await t.db.prepare("SELECT COUNT(*) AS n FROM generation_jobs WHERE status='pending'").first<any>()).n,0);
    await t.call(`/${one.batch_id}`,'PATCH',{action:'cancel'});
    await t.add('Nouvelle demande');await t.call('','POST');const expired=await t.claim();await t.db.prepare("UPDATE contribution_batch_items SET lease_expires_at='2020-01-01' WHERE lease_token=?").bind(expired.lease_token).run();
  // SAFETY: This test reads the known JSON response produced by batchRoutes; the following assertions verify its contents.
    assert.equal((await t.finish(expired,create)).status,409);await t.claim();
    // SAFETY: batchRoutes returns the response contract asserted below.
    assert.equal((await(await t.call()).json() as any).counts.failed,1);
  }finally{await t.runtime.dispose();}
});

test('automatic rejection is explicit, guarded, audited and never creates an image job',async()=>{
  const t=await setup();try {
    for(const name of ['Offre promotionnelle','Nom incertain','Autre type','Nom connu','Annuler'])await t.add(name);
    await t.db.prepare('INSERT INTO entries VALUES(?,1,?,?)').bind('known',JSON.stringify({id:'known',kind:'food',status:'draft',image:null,translations:{fr:{label:'Nom connu',aliases:[]}}}),'old').run();
    await t.call('','POST');
    const reject={...link(''),action:'reject',entryId:null,reason:'Publicité sans rapport avec la cuisine.'};
    const first=await t.claim();
    assert.deepEqual(await (await t.finish(first,reject)).json(),{rejected:true});
    assert.equal((await t.finish(first,reject)).status,409);
    for(const decision of [{...reject,confidence:0.92},{...reject,kind:'tool'},reject])
      assert.deepEqual(await (await t.finish(await t.claim(),decision)).json(),{review:true});
    const last=await t.claim();
    await t.call('/'+last.batch_id,'PATCH',{action:'cancel'});
    assert.equal((await t.finish(last,reject)).status,409);
    assert.equal((await t.db.prepare("SELECT COUNT(*) FROM contributions WHERE status='rejected'").first('COUNT(*)')),1);
    assert.equal((await t.db.prepare("SELECT COUNT(*) FROM audit WHERE action='contribution_reject'").first('COUNT(*)')),1);
    assert.equal((await t.db.prepare("SELECT COUNT(*) FROM generation_jobs").first('COUNT(*)')),0);
    const results=await (await t.call()).json() as any;
    assert.equal(results.counts.rejected,1);
    assert.equal(results.items[0].reason,reject.reason);
  }finally{await t.runtime.dispose();}
});

test('an image in an existing manual draft cannot be published by linking a name',async()=>{
  const t=await setup();try {
    const image={hash:'c'.repeat(64),provenance:'ai',source:'Codex',license:'Generated'};
    const entry={id:'pear',kind:'food',status:'draft',image,translations:{fr:{label:'Poire',aliases:[]}}};
    await t.db.prepare('INSERT INTO entries VALUES(?,1,?,?)').bind(entry.id,JSON.stringify(entry),'old').run();
    await t.add('Poires');await t.call('','POST');
    assert.equal((await t.finish(await t.claim(),link('pear'))).status,200);
    assert.equal(await t.db.prepare('SELECT image_status FROM contribution_batch_items').first('image_status'),'review');
    assert.equal(await t.db.prepare('SELECT count(*) AS n FROM snapshots').first('n'),0);
  }finally{await t.runtime.dispose();}
});

test('a photo arriving during analysis prevents an automatic rejection',async()=>{
  const t=await setup();try {
    await t.add('Objet','fr','tool');await t.call('','POST');
    const job=await t.claim();
    await t.db.prepare("INSERT INTO contribution_photos(contribution_id,hash,object_key,size,width,height,status,created_at) VALUES(?,?,?,10,512,512,'pending',?)")
      .bind(job.contribution_id,'a'.repeat(64),'photo','today').run();
    assert.equal((await t.finish(job,{...link(''),action:'reject',entryId:null,kind:'tool'})).status,409);
    assert.equal(await t.db.prepare('SELECT status FROM contributions').first('status'),'pending');
    assert.equal(await t.db.prepare('SELECT status FROM contribution_photos').first('status'),'pending');
  }finally{await t.runtime.dispose();}
});
