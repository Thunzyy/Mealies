import { z } from 'zod';
import { AuthError, authRoutes, role } from './auth';
import { catalogueConflicts, contributionBatchSchema, contributionSchema, entrySchema, manifestSchema, normalizeCatalogueName, type CatalogueEntry } from '../../shared/catalogue-contract/contract';
import { MAX_IMAGE_BYTES, validateUploadedPng } from './upload';
import { reserveOperations } from './limits';
import { MediaStoreError, pruneUnusedMedia, storeCleanPng } from './media-store';
import { importBatch, UpstreamUnavailableError } from './upstream-import';
import { catalogueOrigin } from '../../shared/catalogue-contract/origin';
import { readUsage } from './usage';
import { readOverview } from './overview';
import { executorOnline } from './execution';
import { generationRoutes, getSettings } from './generation';
import { contributionList, contributionStatus, contributionSummary, indexLegacyToolNames, ProposalError, ToolIndexPendingError, toolRequestKey } from './contributions';
import { EntryWriteError, saveEntry } from './entries';
import { importRateKey } from './upstream-export';
import { bankManifest, syncPublicBank } from './public-bank';
import { hasUnpublishedChanges, publicationEntries } from './publication-state';
import { batchRoutes } from './batches';
import { providerRoutes } from './providers';
import { runNotifications } from './notifications/run';
import { ANALYSIS_CRONS, IMAGE_CRONS, NOTIFICATION_CRON, runCmsAnalysis, runCmsImage } from './cms-runner';
import { notificationRoutes } from './notifications/routes';
import type { MailSender } from './notifications/smtp';
import { cleanProposal, MAX_FORM_BYTES, prepareAdoption, previewPhoto, proposeToolPhoto, retryProposalCleanup } from './contribution-photos';

export interface Env {
  LOCAL_EXECUTOR?: string;
  DB: D1Database;
  IMAGES: R2Bucket;
  // Optional public bucket mirroring the published catalogue for self-hosted imports (src/public-bank.ts).
  PUBLIC_BANK?: R2Bucket;
  // Cloudflare Images binding: fits images generated in the CMS into the 512 px catalogue square.
  IMAGE_TRANSFORM: ImagesBinding;
  ASSETS: Fetcher;
  ADMIN_TOKEN: string;
  AUTOMATION_TOKEN?: string;
  PUBLIC_ORIGIN?: string;
  // Self-hosted behind Cloudflare Access: the owner signs in with Access instead of a CMS password.
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  ACCESS_ADMIN_EMAIL?: string;
  CONTRIBUTION_LIMIT: RateLimit;
  AUTH_LIMIT: RateLimit;
  IMPORT_LIMIT: RateLimit;
}
interface StateRow { draft_revision: number; publication_revision: number; current_snapshot: string | null }
interface EntryRow { id: string; revision: number; document: string; updated_at: string }
interface SnapshotRow { id: string; revision: number; document: string; created_at: string }
class RequestError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const response = (body: Parameters<typeof JSON.stringify>[0], status = 200) => Response.json(body, { status });
const now = () => new Date().toISOString();

async function bodyBytes(request: Request, limit: number): Promise<Uint8Array> {
  if (!request.body) throw new RequestError(400, 'Contenu requis.');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    length += part.value.length;
    if (length > limit) { await reader.cancel(); throw new RequestError(413, 'Contenu trop volumineux.'); }
    chunks.push(part.value);
  }
  const joined = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.length; }
  return joined;
}
async function body(request: Request, limit = 128000): Promise<string> {
  return new TextDecoder('utf-8', { fatal: true }).decode(await bodyBytes(request, limit));
}

async function state(env: Env): Promise<StateRow> {
  const result = await env.DB.prepare('SELECT * FROM catalogue_state WHERE id=1').first<StateRow>();
  if (!result) throw new RequestError(503, 'Catalogue non initialisé.');
  return result;
}

/** The working entries, the catalogue state and the entries currently published. */
async function catalogueView(env: Env) {
  const current = await state(env);
  const rows = await env.DB.prepare('SELECT * FROM entries ORDER BY id').all<EntryRow>();
  const snapshot = current.current_snapshot
    ? await env.DB.prepare('SELECT document FROM snapshots WHERE id=?').bind(current.current_snapshot).first<{ document: string }>() : null;
  const published = snapshot ? manifestSchema.parse(JSON.parse(snapshot.document)).entries : null;
  return { current, published, rows: rows.results.map(row => ({ revision: row.revision, updatedAt: row.updated_at, entry: entrySchema.parse(JSON.parse(row.document)) })) };
}

/** Republishes the catalogue from the current entries when that changes it. A save racing another write (an analysis batch, another save) retries. */
async function publishCurrent(env: Env, actor: string, attempt = 0): Promise<void> {
  const view = await catalogueView(env);
  const entries = view.rows.map(row => row.entry);
  if (!hasUnpublishedChanges(entries, view.published)) return;
  try { await publish(env, publicationEntries(entries, view.published), view.current, actor); }
  catch (error) {
    if (attempt < 3 && error instanceof RequestError && error.status === 409 && error.message === CATALOGUE_CHANGED) return publishCurrent(env, actor, attempt + 1);
    throw error;
  }
}
/** Snapshots kept for restore; older ones are pruned at each publication. */
const KEPT_SNAPSHOTS = 30;
const CATALOGUE_CHANGED = 'Le catalogue a changé. Rechargez avant de publier.';

async function publish(env: Env, entries: CatalogueEntry[], expected: StateRow, actor: string) {
  const published = entries.filter(entry => entry.status === 'ready');
  const conflicts = catalogueConflicts(published,'publish');
  if (conflicts.length) throw new RequestError(409, `Noms ambigus : ${conflicts.slice(0, 10).join('; ')}`);
  const available = await env.DB.prepare('SELECT hash FROM media WHERE uploaded=1').all<{ hash: string }>();
  const availableHashes = new Set(available.results.map(item => item.hash));
  for (const entry of published) {
    if (!entry.image || !availableHashes.has(entry.image.hash)) throw new RequestError(409, `Image manquante : ${entry.id}`);
  }
  const revision = expected.publication_revision + 1;
  const timestamp = now();
  const id = crypto.randomUUID();
  const manifest = manifestSchema.parse({ schemaVersion: 1, revision, publishedAt: timestamp, entries: published });
  const serialized = JSON.stringify(manifest);
  if (serialized.length > 8_000_000) throw new RequestError(413, 'Catalogue trop volumineux pour cette version.');
  const result = await env.DB.batch([
    env.DB.prepare('INSERT INTO snapshots(id,revision,document,created_at) SELECT ?,?,?,? FROM catalogue_state WHERE id=1 AND draft_revision=? AND publication_revision=?')
      .bind(id, revision, serialized, timestamp, expected.draft_revision, expected.publication_revision),
    env.DB.prepare('UPDATE catalogue_state SET publication_revision=?, current_snapshot=? WHERE id=1 AND EXISTS(SELECT 1 FROM snapshots WHERE id=?)').bind(revision, id, id),
    env.DB.prepare("UPDATE media SET published=1 WHERE hash IN (SELECT json_extract(value,'$.image.hash') FROM json_each(?,'$.entries')) AND EXISTS(SELECT 1 FROM snapshots WHERE id=?)").bind(serialized, id),
    env.DB.prepare("INSERT INTO audit(actor,action,entity_id,created_at) SELECT ?,'publish',?,? WHERE EXISTS(SELECT 1 FROM snapshots WHERE id=?)").bind(actor, id, timestamp, id),
    env.DB.prepare('DELETE FROM snapshots WHERE revision<=? AND EXISTS(SELECT 1 FROM snapshots WHERE id=?)').bind(revision - KEPT_SNAPSHOTS, id),
  ]);
  if (!result[0].meta.changes) throw new RequestError(409, CATALOGUE_CHANGED);
  return { revision, id };
}

// Loaded on demand: smtp.ts needs cloudflare:sockets, which only exists in the Workers runtime (tests import this module under Node).
const sendMail: MailSender = async (settings, password, mail) => (await import('./notifications/smtp')).sendWithWorkerMailer(settings, password, mail);

async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const auth = await authRoutes(request, env);
  if (auth) return auth;
  // Self-hosted instances importing the public bank tag their image requests; throttle them before any D1/R2 work.
  // The importable manifest is not counted: it is reachable without the tag, so throttling it would only starve importers.
  const importing = request.headers.get('X-Mealie-Import') === '1' && path.startsWith('/media/') && request.method === 'GET';
  if (importing) {
    const allowed = await env.IMPORT_LIMIT.limit({ key: importRateKey(request.headers) });
    if (!allowed.success) throw new RequestError(429, 'Trop de demandes. Réessayez plus tard.');
  }
  if (path === '/api/catalogue' && request.method === 'GET') {
    const current = await state(env);
    const row = current.current_snapshot
      ? await env.DB.prepare('SELECT * FROM snapshots WHERE id=?').bind(current.current_snapshot).first<SnapshotRow>() : null;
    if (url.searchParams.get('importable') === '1') return new Response(JSON.stringify((await bankManifest(env.DB)).manifest), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    const etag = `"catalogue-${current.publication_revision}"`;
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60', ETag: etag };
    if (request.headers.get('If-None-Match') === etag) return new Response(null, { status: 304, headers });
    return new Response(row?.document ?? JSON.stringify({ schemaVersion: 1, revision: 0, publishedAt: '1970-01-01T00:00:00.000Z', entries: [] }), { headers });
  }
  if (path.startsWith('/media/') && request.method === 'GET') {
    const hash = path.slice(7).replace(/\.png$/, '');
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new RequestError(404, 'Image introuvable.');
    const row = await env.DB.prepare('SELECT published,uploaded FROM media WHERE hash=?').bind(hash).first<{ published: number; uploaded:number }>();
    if (importing && await env.DB.prepare("SELECT 1 AS found FROM contribution_photos WHERE hash=? AND status='adopted'").bind(hash).first()) throw new RequestError(404, 'Image introuvable.');
    if (!row?.published) {
      await role(request, env);
      if (!row?.uploaded) throw new RequestError(404,'Image introuvable.');
    }
    if (!await reserveOperations(env.DB, 'read')) throw new RequestError(429, 'Quota quotidien de lectures atteint.');
    const object = await env.IMAGES.get(`${hash}.png`);
    if (!object) throw new RequestError(404, 'Image introuvable.');
    return new Response(object.body, { headers: { 'Content-Type': 'image/png', 'Cache-Control': row?.published ? 'public, max-age=31536000, immutable' : 'no-store', ETag: object.httpEtag } });
  }
  if ((path === '/api/contributions' || path === '/api/contributions/photo') && request.method === 'POST') {
    // Rate key is ephemeral at the edge; IP addresses are never stored in D1.
    const allowed = await env.CONTRIBUTION_LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'local' });
    if (!allowed.success) throw new RequestError(429, 'Trop de demandes. Réessayez plus tard.');
    if (!(await getSettings(env.DB)).settings.acceptContributions) throw new RequestError(503, 'Les propositions sont temporairement fermées.');
    if (path.endsWith('/photo')) {
      const type=request.headers.get('Content-Type')??'';
      if (!/^multipart\/form-data\s*;/i.test(type)) throw new RequestError(415,'Formulaire multipart requis.');
      if (Number(request.headers.get('Content-Length'))>MAX_FORM_BYTES) throw new RequestError(413,'Formulaire trop volumineux.');
      await proposeToolPhoto(env,type,await bodyBytes(request,MAX_FORM_BYTES));
      return response({accepted:true},202);
    }
    const payload = z.union([contributionBatchSchema, contributionSchema]).parse(JSON.parse(await body(request, 16384)));
    const insert = (name: string, kind: 'food' | 'tool', language: string, key: Awaited<ReturnType<typeof toolRequestKey>> | null) =>
      env.DB.prepare('INSERT INTO contributions(name,normalized_name,tool_name_key,language,kind,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(kind,normalized_name,language) DO NOTHING')
        .bind(name, key?.stored ?? normalizeCatalogueName(name), key?.folded ?? null, language, kind, now());
    if ('items' in payload) {
      const batch = payload;
      const statements = [];
      for (const item of batch.items) {
        // Closed or ambiguous utensil requests are skipped; the rest of the recipe still goes through.
        const key = item.kind === 'tool' ? await toolRequestKey(env.DB, item.name, batch.language).catch(error => { if (error instanceof ProposalError) return 'skip' as const; throw error; }) : null;
        if (key === 'skip' || key?.status === 'resolved' || key?.status === 'rejected') continue;
        statements.push(insert(item.name, item.kind, batch.language, key));
      }
      if (statements.length) await env.DB.batch(statements);
      return response({ accepted: true }, 202);
    }
    const item = payload;
    const key = item.kind === 'tool' ? await toolRequestKey(env.DB, item.name, item.language) : null;
    if (key?.status === 'resolved' || key?.status === 'rejected') throw new ProposalError(409, 'request_closed', 'Cette demande a déjà été traitée.');
    await insert(item.name, item.kind ?? 'food', item.language, key).run();
    return response({ accepted: true }, 202);
  }
  if (!path.startsWith('/api/admin/')) {
    if (path.startsWith('/api/') || path.startsWith('/media/')) throw new RequestError(404, 'Route inconnue.');
    return env.ASSETS.fetch(request);
  }
  const actor = await role(request, env);
  if (path === '/api/admin/contributions/index-tool-names' && request.method === 'POST') {
    if (actor !== 'admin') throw new RequestError(403, 'Administration requise.');
    return response({ indexed: await indexLegacyToolNames(env.DB) });
  }
  const batchResponse = await batchRoutes(request,env.DB,actor,()=>body(request,32000));
  if(batchResponse)return batchResponse;
  const providerResponse = await providerRoutes(request, env.DB, actor);
  if (providerResponse) return providerResponse;
  const notificationResponse = await notificationRoutes(request, env, actor, sendMail);
  if (notificationResponse) return notificationResponse;
  const generationResponse = await generationRoutes(request, env.DB, actor, { localExecutor: env.LOCAL_EXECUTOR === '1' });
  if (generationResponse) return generationResponse;
  if (path === '/api/admin/relay' && request.method === 'GET') {
    if (actor !== 'admin') throw new RequestError(403, 'Administration requise.');
    const lastSeen = await env.DB.prepare("SELECT last_seen FROM executors WHERE role='pc'").first<string>('last_seen');
    return response({ connected: executorOnline('pc', lastSeen, Date.now()), lastSeen });
  }
  if (path === '/api/admin/session' && request.method === 'GET') return response({ role: actor });
  if (path === '/api/admin/entries' && request.method === 'GET') {
    const { current, published, rows: entries } = await catalogueView(env);
    return response({ state: { ...current, unpublished: hasUnpublishedChanges(entries.map(item => item.entry), published) }, entries });
  }
  if (path.startsWith('/api/admin/entries/') && request.method === 'PUT') {
    const input = z.object({ expectedRevision: z.number().int().nonnegative(), entry: entrySchema, contributionId: z.number().int().positive().optional() }).strict().parse(JSON.parse(await body(request)));
    if (input.entry.id !== path.slice('/api/admin/entries/'.length)) throw new RequestError(400, 'Identifiant incohérent.');
    if(input.contributionId && actor!=='admin')throw new RequestError(403,'Administration requise.');
    if(input.entry.status==='archived')throw new RequestError(400,'Supprimez la fiche au lieu de l’archiver.');
    // An admin save of a ready entry publishes it: check what the catalogue would become before writing anything.
    const publishing = actor === 'admin' && input.entry.status === 'ready';
    if (publishing) {
      if (!input.entry.image) throw new RequestError(400, 'Ajoutez une illustration avant de publier la fiche.');
      // A photo adopted from a contribution is marked uploaded by the save itself.
      if (!input.contributionId && !await env.DB.prepare('SELECT 1 AS found FROM media WHERE hash=? AND uploaded=1').bind(input.entry.image.hash).first())
        throw new RequestError(400, 'Cette image n’est pas encore disponible. Choisissez-la à nouveau.');
      const view = await catalogueView(env);
      const next = publicationEntries([...view.rows.map(row => row.entry).filter(entry => entry.id !== input.entry.id), input.entry], view.published);
      const conflicts = catalogueConflicts(next, 'publish');
      if (conflicts.length) throw new RequestError(409, `Noms déjà utilisés : ${conflicts.slice(0, 10).join('; ')}`);
    }
    const approvedPhoto=input.contributionId ? await prepareAdoption(env,input.entry,input.contributionId,input.expectedRevision) : undefined;
    const saved=await saveEntry(env.DB,input,actor,approvedPhoto);
    if(approvedPhoto && input.contributionId)await cleanProposal(env,input.contributionId).catch(()=>{});
    if (!publishing) return response({ ...saved, published: false });
    try { await publishCurrent(env, actor); return response({ ...saved, published: true }); }
    catch (error) { if (error instanceof RequestError) return response({ ...saved, published: false, publishError: error.message }); throw error; }
  }
  if (path === '/api/admin/images' && request.method === 'POST') {
    const contentLength = Number(request.headers.get('Content-Length'));
    if (!contentLength || contentLength > MAX_IMAGE_BYTES) throw new RequestError(413, 'PNG requis, maximum 4 Mo.');
    const bytes = await bodyBytes(request, MAX_IMAGE_BYTES);
    let clean: Uint8Array;
    try { clean = await validateUploadedPng(bytes); } catch (error) { throw new RequestError(400, error instanceof Error ? error.message : 'Image invalide.'); }
    try { return response(await storeCleanPng(env, clean), 201); }
    catch (error) { if (error instanceof MediaStoreError) throw new RequestError(error.reason === 'quota' ? 429 : 409, error.message); throw error; }
  }
  if (actor !== 'admin') throw new RequestError(403, 'Cette action demande un administrateur.');
  if (path === '/api/admin/upstream-import' && request.method === 'POST') {
    const input = z.object({ origin: z.string(), after: z.string().nullable() }).strict().parse(JSON.parse(await body(request)));
    if (catalogueOrigin(input.origin) !== input.origin) throw new RequestError(400, 'Origine https requise.');
    let report;
    try { report = await importBatch(env, input.origin, input.after); }
    catch (error) { if (error instanceof UpstreamUnavailableError) throw new RequestError(502, 'Banque publique indisponible.'); throw error; }
    if (report.imported.length) {
      await env.DB.prepare("INSERT INTO audit(actor,action,entity_id,created_at) VALUES('admin','upstream_import',?,?)").bind(input.origin, now()).run();
      // Imported entries are saved ready; like any save, they reach the app only once published.
      await publishCurrent(env, actor);
    }
    return response(report);
  }
  if (path === '/api/admin/usage' && request.method === 'GET') return response(await readUsage(env.DB));
  if (path === '/api/admin/overview' && request.method === 'GET') return response(await readOverview(env));
  if (path === '/api/admin/publish' && request.method === 'POST') {
    const input = z.object({ draftRevision: z.number().int(), publicationRevision: z.number().int() }).strict().parse(JSON.parse(await body(request)));
    const view = await catalogueView(env);
    return response(await publish(env, publicationEntries(view.rows.map(row => row.entry), view.published), { draft_revision: input.draftRevision, publication_revision: input.publicationRevision, current_snapshot: null }, actor));
  }
  if (path === '/api/admin/republish' && request.method === 'POST') {
    await publishCurrent(env, actor);
    return response({ published: true });
  }
  if (path.startsWith('/api/admin/entries/') && request.method === 'DELETE') {
    const id = z.string().regex(/^[a-z][a-z0-9-]{1,79}$/).parse(path.slice('/api/admin/entries/'.length));
    const revision = z.coerce.number().int().positive().parse(url.searchParams.get('revision'));
    const exists = 'EXISTS(SELECT 1 FROM entries WHERE id=? AND revision=?)';
    const timestamp = now();
    // One transaction: detach what references the entry, drop its image requests, then erase it.
    // Names it had resolved go back to pending, so they can be linked, created again or rejected.
    const result = await env.DB.batch([
      env.DB.prepare(`UPDATE contribution_batch_items SET entry_id=NULL,generation_id=NULL,image_status=CASE WHEN image_status IN ('waiting','queued') THEN 'cancelled' ELSE image_status END WHERE (entry_id=? OR generation_id IN (SELECT id FROM generation_jobs WHERE entry_id=?)) AND ${exists}`).bind(id, id, id, revision),
      env.DB.prepare(`UPDATE contributions SET entry_id=NULL,status=CASE WHEN status='resolved' THEN 'pending' ELSE status END,resolved_at=CASE WHEN status='resolved' THEN NULL ELSE resolved_at END WHERE entry_id=? AND ${exists}`).bind(id, id, revision),
      env.DB.prepare(`DELETE FROM generation_jobs WHERE entry_id=? AND ${exists}`).bind(id, id, revision),
      env.DB.prepare('DELETE FROM entries WHERE id=? AND revision=?').bind(id, revision),
      env.DB.prepare('UPDATE catalogue_state SET draft_revision=draft_revision+1 WHERE id=1 AND changes()>0'),
      env.DB.prepare("INSERT INTO audit(actor,action,entity_id,created_at) SELECT ?,'delete',?,? WHERE changes()>0").bind(actor, id, timestamp),
    ]);
    if (!result[3].meta.changes) throw new RequestError(409, 'Cette fiche a été modifiée ou supprimée. Rechargez-la.');
    try { await publishCurrent(env, actor); return response({ deleted: true, published: true }); }
    catch (error) { if (error instanceof RequestError) return response({ deleted: true, published: false, publishError: error.message }); throw error; }
  }
  if (path === '/api/admin/history' && request.method === 'GET') {
    const snapshots = await env.DB.prepare('SELECT id,revision,created_at FROM snapshots ORDER BY revision DESC LIMIT 100').all();
    const audit = await env.DB.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 100').all();
    return response({ snapshots: snapshots.results, audit: audit.results });
  }
  if (path === '/api/admin/restore' && request.method === 'POST') {
    const input = z.object({ id: z.string().uuid(), draftRevision: z.number().int(), publicationRevision: z.number().int() }).strict().parse(JSON.parse(await body(request)));
    const snapshot = await env.DB.prepare('SELECT * FROM snapshots WHERE id=?').bind(input.id).first<SnapshotRow>();
    if (!snapshot) throw new RequestError(404, 'Version inconnue.');
    return response(await publish(env, manifestSchema.parse(JSON.parse(snapshot.document)).entries, { draft_revision: input.draftRevision, publication_revision: input.publicationRevision, current_snapshot: null }, 'admin-restore'));
  }
  if (path === '/api/admin/contributions' && request.method === 'GET') {
    await retryProposalCleanup(env).catch(()=>{});
    return response(await contributionList(env.DB,url));
  }
  if (path === '/api/admin/contributions/summary' && request.method === 'GET') return response(await contributionSummary(env.DB));
  const preview=path.match(/^\/api\/admin\/contributions\/(\d+)\/photo$/);
  if(preview&&request.method==='GET')return previewPhoto(env,z.coerce.number().int().positive().parse(preview[1]));
  if (path.startsWith('/api/admin/contributions/') && request.method === 'PATCH') {
    const id = z.coerce.number().int().positive().parse(path.split('/').pop());
    const input = z.object({ status: contributionStatus, entryId:z.string().min(2).max(80).optional() }).strict().parse(JSON.parse(await body(request)));
    if(input.entryId && input.status!=='resolved')throw new RequestError(400,'Une fiche se lie à une contribution traitée.');
    const result = await env.DB.batch([
      env.DB.prepare(`UPDATE contributions SET status=?,resolved_at=CASE WHEN ?='resolved' THEN ? ELSE NULL END,entry_id=COALESCE(?,entry_id) WHERE id=?
        AND (? IS NULL OR EXISTS(SELECT 1 FROM entries WHERE id=? AND json_extract(document,'$.status')<>'archived' AND json_extract(document,'$.kind')=contributions.kind))
        AND NOT EXISTS(SELECT 1 FROM contribution_photos WHERE contribution_id=contributions.id AND
        ((?='resolved' AND status IN ('pending','uploading')) OR (?='rejected' AND status='uploading' AND lease_until>?)))`)
        .bind(input.status,input.status,now(),input.entryId??null,id,input.entryId??null,input.entryId??null,input.status,input.status,now()),
      env.DB.prepare("UPDATE contribution_photos SET status='rejected' WHERE changes()>0 AND ?='rejected' AND status IN ('uploading','pending') AND contribution_id=?").bind(input.status,id),
    ]);
    if (!result[0].meta.changes) {
      const waiting=await env.DB.prepare("SELECT 1 AS waiting FROM contribution_photos WHERE contribution_id=? AND status IN ('pending','uploading')").bind(id).first();
      if(waiting)throw new RequestError(409,'Validez ou rejetez la photo après sa réception.');
      throw new RequestError(404,'Contribution introuvable.');
    }
    if(input.status==='rejected')await cleanProposal(env,id).catch(()=>{});
    if(input.status==='pending')await retryProposalCleanup(env).catch(()=>{});
    return response({ updated: true });
  }
  throw new RequestError(404, 'Route inconnue.');
}

export default {
  // Each step has its own Cron Trigger: one invocation cannot fit more than one step in the free plan's CPU time.
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const logged = (step: string) => <T>(error: T) => { console.error(`${step} failed`, error instanceof Error ? error.name : 'error'); };
    let step: Promise<unknown>;
    if (controller.cron === NOTIFICATION_CRON) {
      const at = new Date(controller.scheduledTime);
      // The same minute mirrors a new publication into the public bank and, once an hour, removes images nothing uses any more.
      step = Promise.all([runNotifications(env, at, sendMail).catch(logged('notifications')), syncPublicBank(env).catch(logged('bank')), at.getUTCMinutes() === 0 ? pruneUnusedMedia(env).catch(logged('media')) : null]);
    }
    else if (ANALYSIS_CRONS.includes(controller.cron)) step = runCmsAnalysis(env).catch(logged('analysis'));
    else if (IMAGE_CRONS.includes(controller.cron)) step = runCmsImage(env).catch(logged('image'));
    else { console.warn('unknown cron trigger', controller.cron); return; }
    // Awaited as well: waitUntil alone may stop 30 s after the handler returns, and image generation often takes longer.
    ctx.waitUntil(step);
    await step;
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    const path = new URL(request.url).pathname;
    let result: Response;
    try {
      if (request.method === 'OPTIONS' && (path === '/api/catalogue' || path === '/api/contributions' || path === '/api/contributions/photo' || path.startsWith('/media/'))) {
        result = new Response(null, { status: 204, headers: { 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, If-None-Match, X-Mealie-Import' } });
      } else result = await handle(request, env);
    } catch (error) {
      result = error instanceof ProposalError ? response({error:error.message,code:error.code},error.status)
        : error instanceof RequestError || error instanceof AuthError || error instanceof EntryWriteError || error instanceof ToolIndexPendingError ? response({ error: error.message }, error.status)
        : error instanceof z.ZodError || error instanceof SyntaxError ? response({ error: 'Données invalides.' }, 400)
          : response({ error: 'Service indisponible. Réessayez plus tard.' }, 500);
    }
    const secured = new Response(result.body, result);
    secured.headers.set('X-Content-Type-Options', 'nosniff');
    secured.headers.set('Referrer-Policy', 'no-referrer');
    secured.headers.set('Content-Security-Policy', "default-src 'self'; img-src 'self' blob:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    if (path.startsWith('/api/admin/')) secured.headers.set('Cache-Control', 'no-store');
    else if (path.startsWith('/api/') || path.startsWith('/media/')) secured.headers.set('Access-Control-Allow-Origin', '*');
    return secured;
  },
};
