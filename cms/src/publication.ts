import { catalogueConflicts, entrySchema, manifestSchema, type CatalogueEntry } from '../../shared/catalogue-contract/contract';

type BatchScope = { batchId:string; entryId:string; revision:number };
export interface StateRow { draft_revision: number; publication_revision: number; current_snapshot: string | null }
export class RequestError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Snapshots kept for restore; older ones are pruned at each publication. */
const KEPT_SNAPSHOTS = 30;
export const CATALOGUE_CHANGED = 'Le catalogue a changé. Rechargez avant de publier.';

export async function publish(env: {DB:D1Database}, entries: CatalogueEntry[], expected: StateRow, actor: string, scope?: BatchScope) {
  const published = entries.filter(entry => entry.status === 'ready');
  const conflicts = catalogueConflicts(published,'publish');
  if (conflicts.length) throw new RequestError(409, `Noms ambigus : ${conflicts.slice(0, 10).join('; ')}`);
  const available = await env.DB.prepare('SELECT hash FROM media WHERE uploaded=1').all<{ hash: string }>();
  const availableHashes = new Set(available.results.map(item => item.hash));
  for (const entry of published) {
    if (!entry.image || !availableHashes.has(entry.image.hash)) throw new RequestError(409, `Image manquante : ${entry.id}`);
  }
  const revision = expected.publication_revision + 1;
  const timestamp = new Date().toISOString();
  const id = crypto.randomUUID();
  const manifest = manifestSchema.parse({ schemaVersion: 1, revision, publishedAt: timestamp, entries: published });
  const serialized = JSON.stringify(manifest);
  if (serialized.length > 8_000_000) throw new RequestError(413, 'Catalogue trop volumineux pour cette version.');
  // The snapshot and promotion of a batch draft must succeed together. Never
  // promote a replacement edited after the job, or a cancelled batch.
  const gate = scope ? ` AND EXISTS(SELECT 1 FROM contribution_batches WHERE id=? AND status<>'cancelled')
    AND EXISTS(SELECT 1 FROM entries WHERE id=? AND revision=?)
    AND NOT EXISTS(SELECT 1 FROM contributions c JOIN contribution_photos p ON p.contribution_id=c.id
      WHERE c.entry_id=? AND c.status='pending' AND p.status IN ('pending','uploading'))` : '';
  const result = await env.DB.batch([
    env.DB.prepare('INSERT INTO snapshots(id,revision,document,created_at) SELECT ?,?,?,? FROM catalogue_state WHERE id=1 AND draft_revision=? AND publication_revision=?'+gate)
      .bind(id, revision, serialized, timestamp, expected.draft_revision, expected.publication_revision,
        ...(scope ? [scope.batchId,scope.entryId,scope.revision,scope.entryId] : [])),
    ...(scope ? [
      env.DB.prepare(`UPDATE entries SET document=json_set(document,'$.status','ready'),updated_at=?,revision=revision+1
        WHERE id=? AND json_extract(document,'$.status')='draft' AND EXISTS(SELECT 1 FROM snapshots WHERE id=?)`).bind(timestamp,scope.entryId,id),
      env.DB.prepare('UPDATE catalogue_state SET draft_revision=draft_revision+1 WHERE id=1 AND changes()>0'),
      env.DB.prepare(`UPDATE contribution_batch_items SET image_status='published' WHERE batch_id=? AND entry_id=?
        AND status='applied' AND EXISTS(SELECT 1 FROM snapshots WHERE id=?)`).bind(scope.batchId,scope.entryId,id),
    ] : []),
    env.DB.prepare('UPDATE catalogue_state SET publication_revision=?, current_snapshot=? WHERE id=1 AND EXISTS(SELECT 1 FROM snapshots WHERE id=?)').bind(revision, id, id),
    env.DB.prepare("UPDATE media SET published=1 WHERE hash IN (SELECT json_extract(value,'$.image.hash') FROM json_each(?,'$.entries')) AND EXISTS(SELECT 1 FROM snapshots WHERE id=?)").bind(serialized, id),
    env.DB.prepare("INSERT INTO audit(actor,action,entity_id,created_at) SELECT ?,'publish',?,? WHERE EXISTS(SELECT 1 FROM snapshots WHERE id=?)").bind(actor, id, timestamp, id),
    env.DB.prepare('DELETE FROM snapshots WHERE revision<=? AND EXISTS(SELECT 1 FROM snapshots WHERE id=?)').bind(revision - KEPT_SNAPSHOTS, id),
  ]);
  if (!result[0].meta.changes) throw new RequestError(409, CATALOGUE_CHANGED);
  return { revision, id };
}

// Only replace this entry in the live snapshot. A bulk run must not publish
// pending admin edits or undo a restore elsewhere in the catalogue.
export async function publishBatchEntry(db:D1Database, scope:BatchScope, previous?:CatalogueEntry):Promise<void> {
  const {batchId,entryId,revision}=scope;
  for(let attempt=0;attempt<3;attempt++) {
    try {
      const row=await db.prepare(`SELECT c.*,e.document AS entry,s.document AS snapshot
        FROM catalogue_state c JOIN entries e ON e.id=? AND e.revision=?
        LEFT JOIN snapshots s ON s.id=c.current_snapshot WHERE c.id=1`)
        .bind(entryId,revision).first<StateRow & {entry:string;snapshot:string|null}>();
      if(!row || (row.current_snapshot && !row.snapshot))break;
      const entry=entrySchema.parse(JSON.parse(row.entry));
      if(!entry.image)break;
      const live=row.snapshot ? manifestSchema.parse(JSON.parse(row.snapshot)).entries : [];
      const current=live.find(value=>value.id===entryId);
      // An alias may only extend the version already public. A new generated
      // image may only fill a gap, never replace an existing public image.
      if(previous ? JSON.stringify(current)!==JSON.stringify(previous) : !!current)break;
      if(previous && JSON.stringify(current)===JSON.stringify(entry)) {
        await db.prepare("UPDATE contribution_batch_items SET image_status='published' WHERE batch_id=? AND entry_id=? AND status='applied'").bind(batchId,entryId).run();
        return;
      }
      entry.status='ready';
      const next=live.filter(value=>value.id!==entryId);
      next.push(entry);
      next.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
      await publish({DB:db},next,row,'automation',scope);
      return;
    } catch(error) {
      if(error instanceof RequestError && error.message===CATALOGUE_CHANGED)continue;
      console.warn('Batch publication deferred',error instanceof Error?error.name:'error');
      break;
    }
  }
  // An image was already paid for and saved. Keep it for review instead of
  // reporting generation failure and charging again on retry.
  await db.prepare(`UPDATE contribution_batch_items SET image_status='review'
    WHERE batch_id=? AND entry_id=? AND status='applied' AND image_status NOT IN ('cancelled','published')`).bind(batchId,entryId).run();
}
