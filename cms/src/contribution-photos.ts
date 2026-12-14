import { contributionSchema, entrySchema, normalizeToolName, type CatalogueEntry } from '../../shared/catalogue-contract/contract';
import { findPhoto } from '../../shared/catalogue-contract/photoCatalogue';
import { ProposalError, toolRequestKey } from './contributions';
import { reserveImage, reserveOperations } from './limits';
import { sha256 } from './images';
import { validateUploadedPng } from './upload';

const MAX_BYTES = 1_200_000;
export const MAX_FORM_BYTES = MAX_BYTES + 16_384;
const DAILY_PHOTOS = 40;
const MAX_WAITING = 200;
type Bindings = { DB: D1Database; IMAGES: R2Bucket };
type Photo = {
  contribution_id: number; hash: string; object_key: string; size: number; width: number; height: number;
  status: 'uploading'|'pending'|'adopted'|'rejected'; lease_token: string|null; lease_until: string|null;
};
const conflict = (code: string, message: string) => new ProposalError(409, code, message);
const limited = () => new ProposalError(429, 'quota', 'Limite des propositions photo atteinte. Réessayez plus tard.');
const privateKey = (key: string) => 'proposals/' + key + '.png';

async function checkIllustration(db: D1Database, name: string) {
  const published = () => conflict('already_illustrated', 'Cet ustensile possède déjà une illustration.');
  if (findPhoto('tool', name)) throw published();
  // Compare all languages, including the currently published edition when its draft has been renamed.
  const sources = await db.prepare(`SELECT 1 AS public,t.value AS document FROM catalogue_state s
    JOIN snapshots p ON p.id=s.current_snapshot JOIN json_each(p.document,'$.entries') t
    WHERE s.id=1 AND json_extract(t.value,'$.kind')='tool'
    UNION ALL SELECT 0,document FROM entries WHERE json_extract(document,'$.kind')='tool'
    AND json_extract(document,'$.status')<>'archived' AND json_extract(document,'$.image.hash') IS NOT NULL`).all<{public:number;document:string}>();
  const normalized = normalizeToolName(name);
  for (const item of sources.results) {
    const entry = entrySchema.parse(JSON.parse(item.document));
    if (entry.image && Object.values(entry.translations).some(t => [t.label,...t.aliases].some(alias => normalizeToolName(alias) === normalized))) {
      throw item.public ? published() : conflict('photo_pending','Une illustration est déjà en préparation pour cet ustensile.');
    }
  }
}

// Keys are unique to a submission. Never remove a content-addressed catalogue image on rejection.
export async function cleanProposal(env: Bindings, id: number) {
  const photo = await env.DB.prepare("SELECT object_key FROM contribution_photos WHERE contribution_id=? AND status IN ('rejected','adopted') AND cleaned=0")
    .bind(id).first<{object_key:string}>();
  if (!photo) return;
  if (!await reserveOperations(env.DB,'write')) throw limited();
  await env.IMAGES.delete(privateKey(photo.object_key));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM media WHERE hash=?').bind(photo.object_key),
    env.DB.prepare('UPDATE contribution_photos SET cleaned=1 WHERE contribution_id=? AND object_key=?').bind(id,photo.object_key),
  ]);
}

export async function retryProposalCleanup(env:Bindings) {
  // A terminated Worker may have written to R2 before recording the receipt. Preserve its
  // storage reservation until the private object has been deleted and retry on failure.
  const cutoff=new Date(Date.now()-86_400_000).toISOString();
  await env.DB.prepare(`UPDATE contribution_photos SET status='rejected',lease_token=NULL WHERE contribution_id=(
    SELECT contribution_id FROM contribution_photos WHERE status='uploading' AND lease_until<=? AND created_at<=? LIMIT 1)`)
    .bind(cutoff,cutoff).run();
  const row=await env.DB.prepare("SELECT contribution_id FROM contribution_photos WHERE status IN ('rejected','adopted') AND cleaned=0 LIMIT 1").first<{contribution_id:number}>();
  if(row)await cleanProposal(env,row.contribution_id);
  await env.DB.prepare(`DELETE FROM contribution_photos WHERE status='rejected' AND cleaned=1
    AND EXISTS(SELECT 1 FROM contributions c WHERE c.id=contribution_id AND c.status='pending')`).run();
}

export async function proposeToolPhoto(env: Bindings, contentType: string, bytes: Uint8Array) {
  let form: FormData;
  try { form = await new Response(new Uint8Array(bytes),{headers:{'Content-Type':contentType}}).formData(); }
  catch { throw new ProposalError(400,'invalid_photo','Formulaire photo invalide.'); }
  const fields = ['name','language','kind','consent','image'];
  if ([...form.keys()].some(k=>!fields.includes(k)) || fields.some(k=>form.getAll(k).length!==1) || form.get('kind')!=='tool') {
    throw new ProposalError(400,'invalid_fields','Champs de proposition invalides.');
  }
  const item = contributionSchema.parse({kind:'tool',name:form.get('name'),language:form.get('language'),consent:form.get('consent')==='true'});
  const file = form.get('image');
  if (!(file instanceof File) || file.type !== 'image/png' || !file.size || file.size>MAX_BYTES) {
    throw new ProposalError(400,'invalid_photo','Un PNG de 1,2 Mo maximum est requis.');
  }
  await checkIllustration(env.DB,item.name);
  let clean: Uint8Array;
  try { clean=await validateUploadedPng(new Uint8Array(await file.arrayBuffer()),{maxDimension:512,allowRgb:true}); }
  catch { throw new ProposalError(400,'invalid_photo','Un PNG RGB ou RGBA de 32 à 512 pixels est requis.'); }
  const hash=await sha256(clean), { stored:name, folded }=await toolRequestKey(env.DB,item.name,item.language);
  await retryProposalCleanup(env).catch(()=>{});
  const dimensions=new DataView(clean.buffer,clean.byteOffset,clean.byteLength), width=dimensions.getUint32(16),height=dimensions.getUint32(20);
  const now=new Date().toISOString(), until=new Date(Date.now()+120_000).toISOString(), token=crypto.randomUUID();
  const key='proposal-'+crypto.randomUUID(),day=now.slice(0,10);
  const capacity=`COALESCE((SELECT received FROM contribution_photo_days WHERE day=?),0)<? AND
    (SELECT COUNT(*) FROM contribution_photos WHERE status IN ('uploading','pending'))<?`;
  const result=await env.DB.batch<Photo & {request_status:string}>([
    env.DB.prepare(`INSERT INTO contributions(name,normalized_name,tool_name_key,language,kind,created_at) SELECT ?,?,?,?,'tool',? WHERE ${capacity} ON CONFLICT DO NOTHING`)
      .bind(item.name,name,folded,item.language,now,day,DAILY_PHOTOS,MAX_WAITING),
    env.DB.prepare(`UPDATE contributions SET status='pending',resolved_at=NULL WHERE kind='tool' AND normalized_name=? AND language=? AND status='resolved'
      AND NOT EXISTS(SELECT 1 FROM contribution_photos WHERE contribution_id=contributions.id)
      AND EXISTS(SELECT 1 FROM entries WHERE id=contributions.entry_id AND json_extract(document,'$.kind')='tool'
      AND json_extract(document,'$.status')<>'archived' AND json_extract(document,'$.image.hash') IS NULL) AND ${capacity}`)
      .bind(name,item.language,day,DAILY_PHOTOS,MAX_WAITING),
    env.DB.prepare(`INSERT INTO contribution_photos(contribution_id,hash,object_key,size,width,height,status,created_at,lease_token,lease_until)
      SELECT id,?,?,?,?,?,'uploading',?,?,? FROM contributions WHERE kind='tool' AND normalized_name=? AND language=? AND status='pending' AND ${capacity} ON CONFLICT DO NOTHING`)
      .bind(hash,key,clean.length,width,height,now,token,until,name,item.language,day,DAILY_PHOTOS,MAX_WAITING),
    env.DB.prepare('INSERT INTO contribution_photo_days(day,received) SELECT ?,1 WHERE changes()>0 ON CONFLICT(day) DO UPDATE SET received=received+1').bind(day),
    env.DB.prepare(`UPDATE contribution_photos SET lease_token=?,lease_until=? WHERE contribution_id=(SELECT id FROM contributions WHERE kind='tool' AND normalized_name=? AND language=? AND status='pending')
      AND status='uploading' AND hash=? AND lease_until<=?`).bind(token,until,name,item.language,hash,now),
    env.DB.prepare(`UPDATE generation_jobs SET status='cancelled',completed_at=? WHERE status='pending' AND batch_id IS NOT NULL AND entry_id=(
      SELECT c.entry_id FROM contributions c JOIN contribution_photos p ON p.contribution_id=c.id WHERE p.lease_token=?)`).bind(now,token),
    env.DB.prepare(`UPDATE contribution_batch_items SET status='review',decision='review',image_status='none',reason='Une photo proposée attend la validation d’un administrateur.'
      WHERE (status IN ('analyzing','pending','failed') OR (status='applied' AND image_status IN ('waiting','queued','failed')))
      AND contribution_id IN (SELECT contribution_id FROM contribution_photos WHERE lease_token=?)`).bind(token),
    env.DB.prepare(`SELECT c.status AS request_status,p.* FROM contributions c LEFT JOIN contribution_photos p ON c.id=p.contribution_id
      WHERE c.kind='tool' AND c.normalized_name=? AND c.language=?`).bind(name,item.language),
  ]);
  const photo=result[result.length-1].results[0];
  if (photo && photo.request_status!=='pending') throw conflict('request_closed','Cette demande a déjà été traitée.');
  if (!photo?.object_key) throw limited();
  if (photo.status==='rejected' || photo.status==='adopted') throw conflict('request_closed','Cette photo a déjà été traitée.');
  if (photo.hash!==hash) throw conflict('photo_pending','Une autre photo a déjà été proposée pour ce nom.');
  if (photo.status==='pending') return;
  if (photo.lease_token!==token) throw conflict('upload_in_progress','Cette photo est en cours de réception.');
  try {
    if (!await reserveImage(env.DB,photo.object_key,width,height,clean.length) || !await reserveOperations(env.DB,'write')) throw limited();
    await env.IMAGES.put(privateKey(photo.object_key),clean,{httpMetadata:{contentType:'image/png'}});
    const ready=await env.DB.prepare("UPDATE contribution_photos SET status='pending',lease_token=NULL,lease_until=NULL WHERE contribution_id=? AND status='uploading' AND lease_token=?")
      .bind(photo.contribution_id,token).run();
    if (!ready.meta.changes) {
      const winner=await env.DB.prepare('SELECT status FROM contribution_photos WHERE object_key=?').bind(photo.object_key).first<{status:string}>();
      if(winner?.status==='pending')return;
      if(!winner || winner.status==='rejected' || winner.status==='adopted')await env.IMAGES.delete(privateKey(photo.object_key));
      throw conflict('upload_in_progress','Proposition modifiée pendant la réception.');
    }
  } catch (error) {
    await env.DB.prepare("UPDATE contribution_photos SET lease_until='' WHERE contribution_id=? AND lease_token=?").bind(photo.contribution_id,token).run();
    throw error;
  }
}

export async function previewPhoto(env: Bindings,id:number) {
  const row=await env.DB.prepare("SELECT p.object_key FROM contribution_photos p JOIN contributions c ON c.id=p.contribution_id WHERE c.id=? AND c.status='pending' AND p.status='pending'").bind(id).first<{object_key:string}>();
  if(!row)throw new ProposalError(404,'missing','Photo indisponible.');
  if(!await reserveOperations(env.DB,'read'))throw limited();
  const file=await env.IMAGES.get(privateKey(row.object_key));
  if(!file)throw new ProposalError(404,'missing','Photo indisponible.');
  return new Response(file.body,{headers:{'Content-Type':'image/png','Cache-Control':'no-store'}});
}

// Copy after explicit approval; publication still requires a ready entry and a separate admin action.
export async function prepareAdoption(env:Bindings,entry:CatalogueEntry,id:number,expectedRevision:number) {
  const photo=await env.DB.prepare("SELECT p.*,c.name FROM contribution_photos p JOIN contributions c ON c.id=p.contribution_id WHERE c.id=? AND c.status='pending' AND p.status IN ('pending','uploading')").bind(id).first<Photo & {name:string}>();
  if (!photo) return undefined;
  if (photo.status!=='pending'||entry.kind!=='tool'||entry.status!=='draft'||entry.image?.provenance!=='photo'||entry.image.hash!==photo.hash ||
      !Object.values(entry.translations).some(t=>[t.label,...t.aliases].some(alias=>normalizeToolName(alias)===normalizeToolName(photo.name)))) {
    throw conflict('photo_pending','Enregistrez la photo proposée dans un brouillon portant le nom demandé, ou rejetez-la.');
  }
  const target=await env.DB.prepare('SELECT revision,document FROM entries WHERE id=?').bind(entry.id).first<{revision:number;document:string}>();
  const existing=target && entrySchema.parse(JSON.parse(target.document));
  if ((target?.revision??0)!==expectedRevision || (existing&&(existing.kind!=='tool'||existing.status==='archived'||existing.image))) {
    throw conflict('target_changed','La fiche est déjà illustrée ou a été modifiée.');
  }
  if (!await reserveImage(env.DB,photo.hash,photo.width,photo.height,photo.size)) throw limited();
  const stored=await env.DB.prepare('SELECT uploaded FROM media WHERE hash=?').bind(photo.hash).first<{uploaded:number}>();
  if (!stored?.uploaded) {
    if (!await reserveOperations(env.DB,'read') || !await reserveOperations(env.DB,'write')) throw limited();
    const file=await env.IMAGES.get(privateKey(photo.object_key));
    if(!file) throw new ProposalError(503,'missing','Photo proposée indisponible.');
    await env.IMAGES.put(photo.hash+'.png',file.body,{httpMetadata:{contentType:'image/png'}});
  }
  return photo.hash;
}
