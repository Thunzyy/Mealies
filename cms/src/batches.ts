import { publishBatchEntry } from './publication';
import { z } from 'zod';
import { catalogueNameNormalizer, entrySchema, type CatalogueEntry } from '../../shared/catalogue-contract/contract';
import { analysisDecisionSchema, availableModelsSchema, type AnalysisDecision } from './analysis-contract';
import { analysisProviderSchema, getSettings, httpClaimantSchema, queueImage, touchExecutor, touchExecutorStatement, type Settings } from './generation';
import { listAnalysisModels, providerKey } from './providers';
import { apiEngine, type AnalysisEngine, type Claimant, type Runner } from './execution';

const json=(value:Parameters<typeof JSON.stringify>[0],status=200)=>Response.json(value,{status});
const now=()=>new Date().toISOString();
type Item={batch_id:string;contribution_id:number;name:string;language:string;kind:CatalogueEntry['kind'];status:string;lease_token:string;catalogue_revision:number};
/** The leased item an executor reports on. */
export type AnalysisItem=Omit<Item,'status'>;
export type AnalysisErrorCode='analysis_failed'|'timeout'|'model_unavailable';
export type ClaimedAnalysisJob=Omit<Item,'status'>&{model:string;effort:string;catalogue:Pick<CatalogueEntry,'id'|'kind'|'translations'>[];provider:AnalysisEngine;apiKey?:string};
type EntryRow={id:string;revision:number;document:string};
const names=(entry:CatalogueEntry)=>Object.values(entry.translations).flatMap(value=>[value.label,...value.aliases]).map(catalogueNameNormalizer(entry.kind));

async function reconcile(db:D1Database) {
  await db.prepare("UPDATE contribution_batch_items SET status='failed',reason='Analyse interrompue. Vous pouvez relancer les erreurs.' WHERE status='analyzing' AND lease_expires_at<?").bind(now()).run();
  await db.prepare(`UPDATE contribution_batch_items SET image_status='cancelled',reason='Une photo proposée attend la validation d’un administrateur.'
    WHERE image_status IN ('waiting','queued') AND entry_id IN (SELECT c.entry_id FROM contributions c
    JOIN contribution_photos p ON p.contribution_id=c.id WHERE c.status='pending' AND p.status IN ('pending','uploading'))`).run();
  await db.prepare("UPDATE contribution_batch_items SET image_status=CASE WHEN EXISTS(SELECT 1 FROM entries e WHERE e.id=entry_id AND json_extract(e.document,'$.image.hash') IS NOT NULL) THEN 'ready' WHEN EXISTS(SELECT 1 FROM generation_jobs g WHERE g.id=generation_id AND (g.run_state='failed' OR g.status='cancelled')) THEN 'failed' ELSE image_status END WHERE image_status='queued'").run();
  await db.prepare("UPDATE contribution_batches SET status='completed' WHERE status='running' AND NOT EXISTS(SELECT 1 FROM contribution_batch_items i WHERE i.batch_id=contribution_batches.id AND (i.status IN ('pending','analyzing') OR i.image_status IN ('waiting','queued')))").run();
}

async function queueWaitingImage(db:D1Database) {
  const row=await db.prepare("SELECT i.batch_id,i.contribution_id,i.entry_id,e.revision,e.document FROM contribution_batch_items i JOIN contribution_batches b ON b.id=i.batch_id JOIN entries e ON e.id=i.entry_id WHERE b.status='running' AND i.image_status='waiting' ORDER BY i.contribution_id LIMIT 1").first<{batch_id:string;contribution_id:number;entry_id:string;revision:number;document:string}>();
  if(!row)return;
  const entry=entrySchema.parse(JSON.parse(row.document));
  if(entry.image || entry.status!=='draft') {
    await db.prepare("UPDATE contribution_batch_items SET image_status=? WHERE batch_id=? AND contribution_id=?").bind(entry.image?'ready':'failed',row.batch_id,row.contribution_id).run();return;
  }
  const queued=await queueImage(db,row.entry_id,row.revision,row.batch_id);
  if(queued.id)await db.prepare("UPDATE contribution_batch_items SET image_status='queued',generation_id=? WHERE batch_id=? AND contribution_id=? AND EXISTS(SELECT 1 FROM contribution_batches WHERE id=? AND status='running')").bind(queued.id,row.batch_id,row.contribution_id,row.batch_id).run();
}

/** A batch created before execution modes has no provider: its model says which local engine runs it. */
export function batchEngine(batch:{provider:string;model:string}):AnalysisEngine {
  if(batch.provider)return analysisProviderSchema.parse(batch.provider);
  return batch.model.startsWith('claude-')?'claude':batch.model.startsWith('grok-')?'grok':'codex';
}

/** A claimed item with its catalogue serialized once by D1, so the Worker never parses or stringifies it entry by entry. */
export type ClaimedAnalysisItem={job:Omit<ClaimedAnalysisJob,'catalogue'>;catalogueJson:string};

/** Reserves the next item of the running batch for the executor of that batch's place, or returns null. Callable without HTTP. */
export async function claimAnalysisJob(db:D1Database,claimant:Claimant,leaseMs:number):Promise<ClaimedAnalysisJob|null> {
  const claimed=await claimAnalysisItem(db,claimant,leaseMs);
  return claimed?{...claimed.job,catalogue:JSON.parse(claimed.catalogueJson)}:null;
}

/** Same claim, catalogue left serialized. A caller that has just read the settings passes them in. */
export async function claimAnalysisItem(db:D1Database,claimant:Claimant,leaseMs:number,current?:{settings:Settings}):Promise<ClaimedAnalysisItem|null> {
  // The partial index contains at most one running batch. Idle relays need no item or settings reads.
  const batch=await db.prepare("SELECT id,runner,provider,model FROM contribution_batches WHERE status='running'").first<{id:string;runner:Runner;provider:string;model:string}>();
  if(!batch)return null;
  await reconcile(db);
  const {settings}=current??await getSettings(db);
  if(!settings.automaticGeneration)return null;
  await queueWaitingImage(db);
  await db.prepare("UPDATE contribution_batch_items SET status='skipped',reason='Contribution déjà traitée ou rejetée.' WHERE status='pending' AND EXISTS(SELECT 1 FROM contributions c WHERE c.id=contribution_id AND c.status<>'pending')").run();
  // The batch keeps the place, engine and model chosen when it was created or retried.
  if(batch.runner!==claimant.role)return null;
  const provider=batchEngine(batch);
  // An old relay (protocol 1) picks its engine from the model name alone: it gets an item only when that
  // guess matches the batch's engine, so it never hands an API or Claude model to Codex. It predates Grok, so never a Grok item.
  if(claimant.protocol===1&&(provider==='grok'||batchEngine({provider:'',model:batch.model})!==provider))return null;
  // The Worker only calls provider APIs.
  if(claimant.role==='cms'&&!apiEngine(provider))return null;
  // A missing key leaves the item pending, so saving the key resumes the batch.
  const apiKey=apiEngine(provider)?await providerKey(db,provider):null;
  if(apiEngine(provider)&&!apiKey)return null;
  const token=crypto.randomUUID(),timestamp=now();
  const result=await db.batch([
    db.prepare("UPDATE contribution_batch_items SET status='analyzing',lease_token=?,lease_expires_at=?,catalogue_revision=(SELECT draft_revision FROM catalogue_state WHERE id=1) WHERE (batch_id,contribution_id)=(SELECT i.batch_id,i.contribution_id FROM contribution_batch_items i JOIN contribution_batches b ON b.id=i.batch_id WHERE b.status='running' AND b.id=? AND b.runner=? AND b.provider=? AND b.model=? AND i.status='pending' ORDER BY i.contribution_id LIMIT 1) AND NOT EXISTS(SELECT 1 FROM contribution_batch_items WHERE status='analyzing')")
      .bind(token,new Date(Date.now()+leaseMs).toISOString(),batch.id,batch.runner,batch.provider,batch.model),
    db.prepare('INSERT INTO contribution_analysis_runs SELECT ?,?,b.model FROM contribution_batches b JOIN contribution_batch_items i ON b.id=i.batch_id WHERE changes()>0 AND i.lease_token=?').bind(token,timestamp,token),
  ]);
  if(!result[0].meta.changes)return null;
  const job=await db.prepare('SELECT i.batch_id,i.contribution_id,i.lease_token,i.catalogue_revision,c.name,c.language,c.kind,b.model,b.effort FROM contribution_batch_items i JOIN contributions c ON c.id=i.contribution_id JOIN contribution_batches b ON b.id=i.batch_id WHERE i.lease_token=?').bind(token).first<Omit<Item,'status'> & {model:string;effort:string}>();
  if(!job)return null;
  // D1 builds the {id,kind,translations} projection; documents were validated when they were written.
  const catalogue=await db.prepare("SELECT COUNT(*) AS count,json_group_array(json_object('id',json_extract(document,'$.id'),'kind',json_extract(document,'$.kind'),'translations',json_extract(document,'$.translations'))) AS json FROM (SELECT document FROM entries WHERE json_extract(document,'$.status')<>'archived' AND json_extract(document,'$.kind')=? ORDER BY id LIMIT 2001)").bind(job.kind).first<{count:number;json:string}>();
  if(!catalogue||catalogue.count>2000||catalogue.json.length>400000) {
    await db.prepare("UPDATE contribution_batch_items SET status='failed',reason='Catalogue trop volumineux pour une analyse complète.' WHERE lease_token=?").bind(token).run();return null;
  }
  const claimed:ClaimedAnalysisItem['job']={...job,provider};
  if(apiKey)claimed.apiKey=apiKey;
  return {job:claimed,catalogueJson:catalogue.json};
}

async function review(db:D1Database,item:AnalysisItem,reason:string) {
  const result=await db.prepare("UPDATE contribution_batch_items SET status='review',decision='review',reason=? WHERE batch_id=? AND contribution_id=? AND status='analyzing' AND lease_token=? AND lease_expires_at>? AND EXISTS(SELECT 1 FROM contribution_batches WHERE id=? AND status='running')")
    .bind(reason,item.batch_id,item.contribution_id,item.lease_token,now(),item.batch_id).run();
  return result.meta.changes?json({review:true}):json({error:'Analyse interrompue.'},409);
}

async function reject(db:D1Database,item:AnalysisItem,reason:string) {
  const timestamp=now();
  const result=await db.batch([
    db.prepare(`UPDATE contribution_batch_items SET status='rejected',decision='reject',reason=?
      WHERE batch_id=? AND contribution_id=? AND status='analyzing' AND lease_token=? AND lease_expires_at>?
      AND EXISTS(SELECT 1 FROM contribution_batches WHERE id=? AND status='running')
      AND EXISTS(SELECT 1 FROM catalogue_state WHERE id=1 AND draft_revision=?)
      AND EXISTS(SELECT 1 FROM contributions WHERE id=? AND status='pending' AND entry_id IS NULL)
      AND NOT EXISTS(SELECT 1 FROM contribution_photos WHERE contribution_id=? AND status IN ('uploading','pending'))`)
      .bind(reason,item.batch_id,item.contribution_id,item.lease_token,timestamp,item.batch_id,item.catalogue_revision,item.contribution_id,item.contribution_id),
    db.prepare("UPDATE contributions SET status='rejected',resolved_at=NULL WHERE id=? AND changes()>0").bind(item.contribution_id),
    db.prepare("INSERT INTO audit(actor,action,entity_id,created_at) SELECT 'automation','contribution_reject',?,? WHERE changes()>0").bind(String(item.contribution_id),timestamp),
  ]);
  return result[0].meta.changes?json({rejected:true}):json({error:'Demande modifiée ou traitement interrompu.'},409);
}

/** Applies a validated decision under the item's lease: 200 when applied or sent to review, 409 when the lease or catalogue moved. */
export async function completeAnalysis(db:D1Database,item:AnalysisItem,decision:AnalysisDecision):Promise<Response> {
  if(decision.action==='review'||decision.confidence<0.9)return review(db,item,decision.reason);
  if(decision.kind!==item.kind)return review(db,item,'Le type proposé diffère de celui de la demande.');
  const state=await db.prepare('SELECT draft_revision FROM catalogue_state WHERE id=1').first<{draft_revision:number}>();
  if(state?.draft_revision!==item.catalogue_revision)return json({error:'Le catalogue a changé pendant l’analyse. Relancez cette demande.'},409);
  const rows=(await db.prepare("SELECT id,revision,document FROM entries WHERE json_extract(document,'$.status')<>'archived' AND json_extract(document,'$.kind')=?").bind(item.kind).all<EntryRow>()).results;
  // Documents were validated when written; the entry written below is validated again before the batch.
  const originals=rows.map(row=>({row,entry:entrySchema.parse(JSON.parse(row.document))}));
  const normalize=catalogueNameNormalizer(item.kind);
  const requested=normalize(item.name);
  const proposed=decision.action==='create'?[requested,...Object.values(decision.names).filter(Boolean).map(normalize)]:[requested];
  const matches=originals.filter(value=>names(value.entry).some(name=>proposed.includes(name)));
  if(decision.action==='reject') {
    if(decision.confidence<0.95||decision.entryId!==null||matches.length)return review(db,item,'Rejet à vérifier. '+decision.reason);
    return reject(db,item,decision.reason);
  }
  if(matches.length>1)return review(db,item,'Plusieurs fiches correspondent aux noms proposés. Choisissez le rattachement.');
  const target=decision.action==='link'?originals.find(value=>value.entry.id===decision.entryId):matches[0];
  if(decision.action==='link'&&(!target||(matches[0]&&matches[0].entry.id!==target.entry.id)))return review(db,item,'La fiche proposée est absente ou un nom appartient déjà à une autre fiche.');
  let entry:CatalogueEntry;
  if(target) {
    entry=structuredClone(target.entry);
    // Reuse the illustration without promoting an existing unreviewed draft.
    if(!names(entry).includes(requested)) {
      const translation=entry.translations[item.language];
      if(translation)translation.aliases.push(item.name);
      else entry.translations[item.language]={label:item.name,aliases:[]};
    }
    if(!entry.image)entry.status='draft';
  }else{
    if(Object.values(decision.names).some(value=>!value))return review(db,item,'Les traductions française, anglaise et allemande sont incomplètes.');
    const slug=decision.names.en.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,60);
    const base=/^[a-z]/.test(slug)?slug:`${item.kind==='tool'?'tool':'ingredient'}-${slug}`;
    const collision=await db.prepare('SELECT id FROM entries WHERE id=?').bind(base).first();
    const id=collision?`${base}-${item.contribution_id}`:base;
    entry={id,kind:decision.kind,status:'draft',image:null,translations:Object.fromEntries(Object.entries(decision.names).map(([lang,label])=>[lang,{label,aliases:[]}]))};
    if(!entry.translations[item.language])entry.translations[item.language]={label:item.name,aliases:[]};
    else if(normalize(entry.translations[item.language].label)!==requested)entry.translations[item.language].aliases.push(item.name);
  }
  const parsed=entrySchema.safeParse(entry);
  if(!parsed.success)return review(db,item,'La fiche proposée ne respecte pas les limites du catalogue.');
  const changed=!target||JSON.stringify(entry)!==JSON.stringify(target.entry),revision=target?.row.revision??0;
  const timestamp=now(),action=target?'link':'create';
  // The first conditional write gates the entire transaction: lease, cancellation,
  // contribution state and catalogue snapshot must all still match.
  const result=await db.batch([
    db.prepare("UPDATE contribution_batch_items SET status='applied',decision=?,reason=?,image_status=? WHERE batch_id=? AND contribution_id=? AND status='analyzing' AND lease_token=? AND lease_expires_at>? AND EXISTS(SELECT 1 FROM contribution_batches WHERE id=? AND status='running') AND EXISTS(SELECT 1 FROM contributions WHERE id=? AND status='pending') AND NOT EXISTS(SELECT 1 FROM contribution_photos p WHERE p.contribution_id=contribution_batch_items.contribution_id AND p.status IN ('uploading','pending')) AND EXISTS(SELECT 1 FROM catalogue_state WHERE id=1 AND draft_revision=?) AND ((?=0 AND NOT EXISTS(SELECT 1 FROM entries WHERE id=?)) OR EXISTS(SELECT 1 FROM entries WHERE id=? AND revision=?))")
      .bind(action,decision.reason,entry.image?(entry.status==='ready'?'ready':'review'):'waiting',item.batch_id,item.contribution_id,item.lease_token,timestamp,item.batch_id,item.contribution_id,item.catalogue_revision,revision,entry.id,entry.id,revision),
    db.prepare('INSERT INTO entries(id,revision,document,updated_at) SELECT ?,1,?,? WHERE changes()>0 ON CONFLICT(id) DO UPDATE SET document=excluded.document,revision=entries.revision+?,updated_at=CASE WHEN ?=1 THEN excluded.updated_at ELSE entries.updated_at END')
      .bind(entry.id,JSON.stringify(entry),timestamp,Number(changed),Number(changed)),
    db.prepare('UPDATE catalogue_state SET draft_revision=draft_revision+? WHERE id=1 AND changes()>0').bind(Number(changed)),
    db.prepare("INSERT INTO audit(actor,action,entity_id,created_at) SELECT 'automation',?,?,? WHERE changes()>0").bind(`contribution_${action}`,entry.id,timestamp),
    db.prepare("UPDATE contributions SET status='resolved',entry_id=?,resolved_at=? WHERE id=? AND changes()>0").bind(entry.id,timestamp,item.contribution_id),
    db.prepare('UPDATE contribution_batch_items SET entry_id=? WHERE batch_id=? AND contribution_id=? AND changes()>0').bind(entry.id,item.batch_id,item.contribution_id),
    // Adding a synonym preserves the subject/image. Keep an existing image job
    // attached to that same revision; ordinary manual edits still invalidate it.
    db.prepare("UPDATE generation_jobs SET entry_revision=? WHERE changes()>0 AND entry_id=? AND entry_revision=? AND status='pending'").bind(revision+Number(changed),entry.id,revision),
  ]);
  if(result[0].meta.changes && target && entry.image && entry.status==='ready') {
    await publishBatchEntry(db,{batchId:item.batch_id,entryId:entry.id,revision:revision+Number(changed)},target.entry);
  }
  return result[0].meta.changes?json({applied:true,entryId:entry.id,decision:action}):json({error:'Demande modifiée ou traitement interrompu.'},409);
}

/** Marks a leased item failed; it is never retried automatically. */
export async function failAnalysis(db:D1Database,item:AnalysisItem,errorCode:AnalysisErrorCode) {
  await db.prepare("UPDATE contribution_batch_items SET status='failed',reason=? WHERE batch_id=? AND contribution_id=? AND status='analyzing' AND lease_token=?").bind(errorCode==='model_unavailable'?'Modèle indisponible. Vérifiez les réglages.':errorCode==='timeout'?'Délai d’analyse dépassé.':'Analyse interrompue ou réponse refusée. Relancez après vérification des réglages.',item.batch_id,item.contribution_id,item.lease_token).run();
}

export async function batchRoutes(request:Request,db:D1Database,actor:'admin'|'automation',readBody:()=>Promise<string>,fetchImpl:typeof fetch=fetch):Promise<Response|null> {
  const url=new URL(request.url),path=url.pathname,root='/api/admin/contribution-batches';
  if(path!=='/api/admin/analysis-models'&&path!==root&&!path.startsWith(root+'/'))return null;
  if(path==='/api/admin/analysis-models'&&request.method==='GET') {
    const requested=url.searchParams.get('provider');
    if(requested!==null) {
      if(actor!=='admin')return json({error:'Administration requise.'},403);
      const provider=z.enum(['openai','anthropic','gemini']).safeParse(requested);
      if(!provider.success)return json({error:'Fournisseur inconnu.'},400);
      const key=await providerKey(db,provider.data);
      if(!key)return json({error:'Enregistrez d’abord la clé API.'},409);
      try{return json({models:availableModelsSchema.parse(await listAnalysisModels(provider.data,key,fetchImpl)),updatedAt:null});}
      catch{return json({error:'Le fournisseur a refusé la clé ou ne répond pas.'},502);}
    }
    const {settings}=await getSettings(db);
    const row=await db.prepare('SELECT models,last_seen FROM executors WHERE role=?').bind(settings.analysisRunner).first<{models:string;last_seen:string}>();
    return json({models:row?availableModelsSchema.parse(JSON.parse(row.models)):[],updatedAt:row?.last_seen??null});
  }
  if(path===root&&request.method==='GET') {
    const {settings}=await getSettings(db),date=now().slice(0,10);
    const analyses=await db.prepare('SELECT COUNT(*) AS count FROM contribution_analysis_runs WHERE started_at>=?').bind(date).first<{count:number}>();
    const generations=await db.prepare('SELECT COUNT(*) AS count FROM generation_jobs WHERE created_at>=?').bind(date).first<{count:number}>();
    const relay=await db.prepare('SELECT last_seen FROM executors WHERE role=?').bind(settings.analysisRunner).first<{last_seen:string}>();
    const usage={analyses:analyses?.count??0,images:generations?.count??0,enabled:settings.automaticGeneration,connected:!!relay&&Date.now()-Date.parse(relay.last_seen)<75000};
    const batch=await db.prepare('SELECT * FROM contribution_batches ORDER BY created_at DESC,id DESC LIMIT 1').first();
    if(!batch)return json({batch:null,counts:{},items:[],nextCursor:null,usage});
    const counts=(await db.prepare('SELECT status,COUNT(*) AS count FROM contribution_batch_items WHERE batch_id=? GROUP BY status').bind(batch.id).all<{status:string;count:number}>()).results;
    const images=(await db.prepare('SELECT image_status,COUNT(*) AS count FROM contribution_batch_items WHERE batch_id=? GROUP BY image_status').bind(batch.id).all<{image_status:string;count:number}>()).results;
    const after=z.coerce.number().int().nonnegative().parse(url.searchParams.get('after')??0);
    const items=(await db.prepare('SELECT i.contribution_id,i.status,i.decision,i.reason,i.entry_id,i.image_status,c.name,c.language,c.kind FROM contribution_batch_items i JOIN contributions c ON c.id=i.contribution_id WHERE batch_id=? AND contribution_id>? ORDER BY contribution_id LIMIT 51').bind(batch.id,after).all()).results;
    return json({batch,counts:Object.fromEntries(counts.map(row=>[row.status,row.count])),images:Object.fromEntries(images.map(row=>[row.image_status,row.count])),items:items.slice(0,50),nextCursor:items.length>50?items[49].contribution_id:null,usage});
  }
  if(path===root&&request.method==='POST') {
    if(actor!=='admin')return json({error:'Administration requise.'},403);
    const {settings}=await getSettings(db),id=crypto.randomUUID();
    const result=await db.batch([
      db.prepare("INSERT INTO contribution_batches(id,model,effort,provider,runner,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM contributions WHERE status='pending') AND NOT EXISTS(SELECT 1 FROM contribution_batches WHERE status='running') ON CONFLICT DO NOTHING").bind(id,settings.analysisModel,settings.analysisEffort,settings.analysisProvider,settings.analysisRunner,now()),
      db.prepare(`INSERT INTO contribution_batch_items(batch_id,contribution_id,status,decision,reason)
        SELECT ?,c.id,CASE WHEN p.status IS NULL THEN 'pending' ELSE 'review' END,CASE WHEN p.status IS NOT NULL THEN 'review' END,
        CASE WHEN p.status IS NOT NULL THEN 'Une photo proposée attend la validation d’un administrateur.' END
        FROM contributions c LEFT JOIN contribution_photos p ON p.contribution_id=c.id AND p.status IN ('uploading','pending')
        WHERE c.status='pending' AND EXISTS(SELECT 1 FROM contribution_batches WHERE id=?)`).bind(id,id),
      db.prepare("UPDATE contribution_batches SET status='completed' WHERE id=? AND NOT EXISTS(SELECT 1 FROM contribution_batch_items WHERE batch_id=? AND status='pending')").bind(id,id),
    ]);
    return result[0].meta.changes?json({id,count:result[1].meta.changes},201):json({error:'Un traitement est déjà en cours ou aucune demande n’est en attente.'},409);
  }
  if(path===root+'/claim'&&request.method==='POST') {
    if(actor!=='automation')return json({error:'Relais requis.'},403);
    const input=z.object({models:availableModelsSchema,...httpClaimantSchema}).strict().parse(JSON.parse(await readBody()));
    const claimant:Claimant={role:input.role,protocol:input.protocol??1};
    await touchExecutor(db,claimant.role,input.models,claimant.protocol);
    return json({job:await claimAnalysisJob(db,claimant,120000)});
  }
  const match=path.match(/^\/api\/admin\/contribution-batches\/([a-f0-9-]{36})(?:\/(\d+))?$/);
  if(match&&request.method==='PATCH') {
    const batchId=z.string().uuid().parse(match[1]);
    if(!match[2]) {
      if(actor!=='admin')return json({error:'Administration requise.'},403);
      const {action}=z.object({action:z.enum(['cancel','retry'])}).strict().parse(JSON.parse(await readBody()));
      if(action==='cancel') {
        await db.batch([
          db.prepare("UPDATE contribution_batches SET status='cancelled' WHERE id=? AND status='running'").bind(batchId),
          db.prepare("UPDATE contribution_batch_items SET status=CASE WHEN status IN ('pending','analyzing') THEN 'skipped' ELSE status END,image_status=CASE WHEN image_status IN ('waiting','queued') THEN 'cancelled' ELSE image_status END WHERE batch_id=? AND EXISTS(SELECT 1 FROM contribution_batches WHERE id=? AND status='cancelled')").bind(batchId,batchId),
          db.prepare("UPDATE generation_jobs SET status='cancelled',completed_at=? WHERE batch_id=? AND status='pending' AND EXISTS(SELECT 1 FROM contribution_batches WHERE id=? AND status='cancelled')").bind(now(),batchId,batchId),
        ]);return json({cancelled:true});
      }
      const {settings}=await getSettings(db);
      const result=await db.batch([
        db.prepare("UPDATE contribution_batches SET status='running',model=?,effort=?,provider=?,runner=? WHERE id=? AND status<>'cancelled' AND NOT EXISTS(SELECT 1 FROM contribution_batches WHERE status='running' AND id<>?) AND EXISTS(SELECT 1 FROM contribution_batch_items WHERE batch_id=? AND (status='failed' OR image_status='failed'))").bind(settings.analysisModel,settings.analysisEffort,settings.analysisProvider,settings.analysisRunner,batchId,batchId,batchId),
        db.prepare("UPDATE generation_jobs SET status='cancelled',completed_at=? WHERE changes()>0 AND status='pending' AND run_state='failed' AND id IN (SELECT generation_id FROM contribution_batch_items WHERE batch_id=?)").bind(now(),batchId),
        db.prepare("UPDATE contribution_batch_items SET status=CASE WHEN status='failed' THEN 'pending' ELSE status END,reason=CASE WHEN status='failed' THEN NULL ELSE reason END,image_status=CASE WHEN image_status='failed' THEN 'waiting' ELSE image_status END WHERE batch_id=? AND EXISTS(SELECT 1 FROM contribution_batches WHERE id=? AND status='running')").bind(batchId,batchId),
      ]);return result[0].meta.changes?json({retried:true}):json({error:'Aucune erreur à relancer ou un autre traitement est actif.'},409);
    }
    if(actor!=='automation')return json({error:'Relais requis.'},403);
    const input=z.discriminatedUnion('action',[
      z.object({action:z.literal('complete'),leaseToken:z.string().uuid(),decision:analysisDecisionSchema}).strict(),
      z.object({action:z.literal('heartbeat'),leaseToken:z.string().uuid()}).strict(),
      z.object({action:z.literal('fail'),leaseToken:z.string().uuid(),errorCode:z.enum(['analysis_failed','timeout','model_unavailable'])}).strict(),
    ]).parse(JSON.parse(await readBody()));
    const item=await db.prepare("SELECT i.*,c.name,c.language,c.kind,b.runner AS runner FROM contribution_batch_items i JOIN contributions c ON c.id=i.contribution_id JOIN contribution_batches b ON b.id=i.batch_id WHERE i.batch_id=? AND i.contribution_id=? AND i.status='analyzing' AND i.lease_token=? AND i.lease_expires_at>? AND b.status='running'")
      .bind(batchId,Number(match[2]),input.leaseToken,now()).first<Item&{runner:Runner}>();
    if(!item)return json({error:'Analyse interrompue ou déjà terminée.'},409);
    if(input.action==='complete')return completeAnalysis(db,item,input.decision);
    if(input.action==='heartbeat')await db.batch([
      db.prepare("UPDATE contribution_batch_items SET lease_expires_at=? WHERE batch_id=? AND contribution_id=? AND status='analyzing' AND lease_token=?").bind(new Date(Date.now()+120000).toISOString(),batchId,item.contribution_id,input.leaseToken),
      touchExecutorStatement(db,item.runner),
    ]);
    else await failAnalysis(db,item,input.errorCode);
    return json({updated:true});
  }
  return json({error:'Méthode indisponible.'},405);
}
