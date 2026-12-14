import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations, migrationFiles } from './migrations';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { z } from 'zod';
import { saveEntry, EntryWriteError } from '../src/entries';
import { contributionList, contributionSummary } from '../src/contributions';
import { cleanEntry, entryIdFromName } from '../web/entryDraft';
import { createTranslator } from '../web/i18n';
import { normalizeCatalogueName, type CatalogueEntry } from '../../shared/catalogue-contract/contract';

test('typed contribution migration preserves existing IDs, active batch items and linked tool history',async()=>{
  const runtime=new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default{fetch(){return new Response("test")}}',d1Databases:['DB'],compatibilityDate:'2026-10-29'}));
  try {
    const db=await runtime.getD1Database('DB');
    const migrate=(file:string)=>applyMigrations(db,[file]);
    await applyMigrations(db,migrationFiles().filter(file=>file<'0009'));
    await db.batch([
      db.prepare("INSERT INTO entries VALUES('tool-original',1,'{\"kind\":\"tool\"}','old')"),
      db.prepare("INSERT INTO contributions(id,name,normalized_name,language,status,created_at,entry_id,resolved_at) VALUES(7,'Balance','balance','fr','pending','old',NULL,NULL),(18,'Fouet','fouet','fr','resolved','old','tool-original','done')"),
      db.prepare("INSERT INTO contribution_batches(id,model,effort,created_at) VALUES('batch','','medium','old')"),
      db.prepare("INSERT INTO contribution_batch_items(batch_id,contribution_id,status,lease_token) VALUES('batch',7,'analyzing','existing')"),
    ]);
    // The bridge Worker uses this same legacy INSERT before and after migration.
    const submitLegacy=()=>db.prepare("INSERT INTO contributions(name,normalized_name,language,created_at) VALUES('Passoire','passoire','fr','new') ON CONFLICT DO NOTHING").run();
    assert.equal((await submitLegacy()).meta.changes,1);
    await migrate('0009_contribution_kinds.sql');
    await migrate('0010_contribution_photos.sql');
    assert.deepEqual((await db.prepare('SELECT id,kind,entry_id,resolved_at FROM contributions ORDER BY id').all()).results,[
      {id:7,kind:'food',entry_id:null,resolved_at:null},{id:18,kind:'tool',entry_id:'tool-original',resolved_at:'done'},{id:19,kind:'food',entry_id:null,resolved_at:null},
    ]);
    assert.equal((await submitLegacy()).meta.changes,0);
    assert.deepEqual(await db.prepare('SELECT contribution_id,status,lease_token FROM contribution_batch_items').first(),{contribution_id:7,status:'analyzing',lease_token:'existing'});
    const tool=await db.prepare("INSERT INTO contributions(kind,name,normalized_name,language,created_at) VALUES('tool','Balance','balance','fr','new') RETURNING id").first<{id:number}>();
    assert.ok(tool && tool.id>19);
    await assert.rejects(db.prepare("INSERT INTO contributions(kind,name,normalized_name,language,created_at) VALUES('tool','BALANCE','balance','fr','new')").run(),/UNIQUE/);
    const food:CatalogueEntry={id:'balance-food',kind:'food',status:'draft',image:null,translations:{fr:{label:'Balance',aliases:[]}}};
    await assert.rejects(saveEntry(db,{entry:food,expectedRevision:0,contributionId:tool.id},'admin'),(e:Error)=>e instanceof EntryWriteError && e.status===409);
    assert.equal((await saveEntry(db,{entry:food,expectedRevision:0},'admin')).resolvedContributions,1);
    assert.deepEqual(await db.prepare("SELECT status,entry_id FROM contributions WHERE id=?").bind(tool.id).first(),{status:'pending',entry_id:null});
    assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results,[]);
  } finally {await runtime.dispose();}
});

test('saving a fiche resolves exact multilingual contributions atomically, without consuming conflicts or rejected requests',async()=>{
  const runtime=new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default{fetch(){return new Response("test")}}',d1Databases:['DB'],compatibilityDate:'2026-10-29'}));
  try{
    const db=await runtime.getD1Database('DB');
    await applyMigrations(db);
    const add=async(name:string,language='fr',status='pending')=>{const row=await db.prepare('INSERT INTO contributions(name,normalized_name,language,status,created_at) VALUES(?,?,?,?,?) RETURNING id').bind(name,normalizeCatalogueName(name),language,status,new Date().toISOString()).first<{id:number}>();return row!.id;};
    const fr=await add('Tofu');const de=await add('Sojaquark','de');const rejected=await add('Tofou','fr','rejected');const composite=await add('Tofu fumé');
    const entry:CatalogueEntry={id:'tofu',kind:'food',status:'draft',image:null,translations:{fr:{label:'Tofu',aliases:['Tofou']},de:{label:'Sojaquark',aliases:[]}}};
    const first=await saveEntry(db,{entry,expectedRevision:0},'admin');assert.equal(first.resolvedContributions,2);
    for(const id of [fr,de]){const row=await db.prepare('SELECT status,entry_id,resolved_at FROM contributions WHERE id=?').bind(id).first<{status:string;entry_id:string;resolved_at:string}>();assert.equal(row?.status,'resolved');assert.equal(row.entry_id,'tofu');assert.ok(row.resolved_at);}
    assert.equal((await db.prepare('SELECT status FROM contributions WHERE id=?').bind(rejected).first<{status:string}>())?.status,'rejected');
    assert.equal((await db.prepare('SELECT status FROM contributions WHERE id=?').bind(composite).first<{status:string}>())?.status,'pending');
    const selected=await add('Nom à corriger');
    await assert.rejects(saveEntry(db,{entry,expectedRevision:0,contributionId:selected},'admin'),(error:Error)=>error instanceof EntryWriteError && error.status===409);
    assert.equal((await db.prepare('SELECT status FROM contributions WHERE id=?').bind(selected).first<{status:string}>())?.status,'pending');
    await assert.rejects(saveEntry(db,{entry,expectedRevision:1,contributionId:selected},'automation'),(error:Error)=>error instanceof EntryWriteError && error.status===403);
    const explicit=await saveEntry(db,{entry,expectedRevision:1,contributionId:selected},'admin');assert.equal(explicit.resolvedContributions,1);
    const afterArchive=await add('Archived');
    await saveEntry(db,{entry:{...entry,id:'archived',status:'archived',translations:{en:{label:'Archived',aliases:[]}}},expectedRevision:0},'admin');
    assert.equal((await db.prepare('SELECT status FROM contributions WHERE id=?').bind(afterArchive).first<{status:string}>())?.status,'pending');
    const matches=await Promise.allSettled([saveEntry(db,{entry,expectedRevision:2},'admin'),saveEntry(db,{entry,expectedRevision:2},'admin')]);assert.equal(matches.filter(result=>result.status==='fulfilled').length,1);
    await db.batch(Array.from({length:505},(_,index)=>db.prepare('INSERT INTO contributions(name,normalized_name,language,created_at) VALUES(?,?,?,?)').bind(`Bulk ${index}`,`bulk ${index}`,'en','2026-10-29T00:00:00Z')));
    const counts=await contributionSummary(db);assert.equal(counts?.pending,507);assert.equal(counts.resolved,3);assert.equal(counts.rejected,1);assert.equal(counts.total,511);
    const firstPage=await contributionList(db,new URL('https://local/api/admin/contributions?status=pending'));
    assert.equal(firstPage.items.length,50);assert.ok(firstPage.nextCursor);
    const secondPage=await contributionList(db,new URL(`https://local/api/admin/contributions?status=pending&before=${firstPage.nextCursor}`));
    assert.equal(secondPage.items.length,50);assert.equal(secondPage.items.some(row=>firstPage.items.some(first=>first.id===row.id)),false);
    assert.equal((await contributionList(db,new URL('https://local/api/admin/contributions?status=resolved'))).items.length,3);
    await assert.rejects(contributionList(db,new URL('https://local/api/admin/contributions?status=invalid')),z.ZodError);
  }finally{await runtime.dispose();}
});

test('draft preparation needs a real name, generates a valid identifier and preserves authored language',()=>{
  const base:CatalogueEntry={id:'',kind:'food',status:'draft',image:null,translations:{fr:{label:'',aliases:[]}}};
  assert.throws(()=>cleanEntry(base,createTranslator('fr')),/au moins un nom/);
  const cleaned=cleanEntry({...base,translations:{fr:{label:'  Farine de blé  ',aliases:['  blé mou  ','']},en:{label:'',aliases:[]}}},createTranslator('fr'));
  assert.equal(cleaned.id,'farine-de-ble');assert.deepEqual(cleaned.translations,{fr:{label:'Farine de blé',aliases:['blé mou']}});
  for(const name of ['豆腐','1','a','1'.repeat(120),' Crème fraîche '])assert.match(entryIdFromName(name),/^[a-z][a-z0-9-]{1,79}$/);
});
