import { catalogueNameNormalizer, entrySchema, type CatalogueEntry } from '../../shared/catalogue-contract/contract';

export class EntryWriteError extends Error {
  constructor(public status:number, message:string) { super(message); }
}
export async function saveEntry(db:D1Database, input:{entry:CatalogueEntry;expectedRevision:number;contributionId?:number}, actor:'admin'|'automation', approvedPhoto?:string) {
  const entry = structuredClone(input.entry);
  if (actor === 'automation') {
    if (input.contributionId) throw new EntryWriteError(403,'Cette action demande un administrateur.');
    entry.status = 'draft';
    const existing = await db.prepare('SELECT document FROM entries WHERE id=?').bind(entry.id).first<{document:string}>();
    if (existing && entrySchema.parse(JSON.parse(existing.document)).status !== 'draft') throw new EntryWriteError(403,'L’automatisation peut modifier uniquement les brouillons.');
  }
  const names = [...new Set(Object.values(entry.translations).flatMap(translation=>[translation.label,...translation.aliases]).map(catalogueNameNormalizer(entry.kind)))];
  const nameColumn = entry.kind === 'tool' ? 'tool_name_key' : 'normalized_name';
  const timestamp = new Date().toISOString();
  // Each changes() gate follows the preceding successful write. Resolution is
  // in the same D1 transaction: a rejected/conflicting save cannot consume a request.
  const result = await db.batch([
    db.prepare(`INSERT INTO entries(id,revision,document,updated_at) SELECT ?,1,?,? WHERE (?=0 OR EXISTS(SELECT 1 FROM entries WHERE id=?))
      AND (? IS NULL OR EXISTS(SELECT 1 FROM contributions WHERE id=? AND kind=? AND status='pending'))
      AND ((? IS NULL AND NOT EXISTS(SELECT 1 FROM contribution_photos WHERE contribution_id=? AND status IN ('pending','uploading'))) OR
      EXISTS(SELECT 1 FROM contribution_photos WHERE contribution_id=? AND status='pending' AND hash=?))
      ON CONFLICT(id) DO UPDATE SET document=excluded.document,revision=entries.revision+1,updated_at=excluded.updated_at WHERE entries.revision=?`)
      .bind(entry.id,JSON.stringify(entry),timestamp,input.expectedRevision,entry.id,input.contributionId??null,input.contributionId??null,entry.kind,approvedPhoto??null,input.contributionId??null,input.contributionId??null,approvedPhoto??null,input.expectedRevision),
    db.prepare('UPDATE catalogue_state SET draft_revision=draft_revision+1 WHERE id=1 AND changes()>0'),
    db.prepare("INSERT INTO audit(actor,action,entity_id,created_at) SELECT ?,'save',?,? WHERE changes()>0").bind(actor,entry.id,timestamp),
    // RETURNING counts the resolved rows: D1's meta.changes also counts the notification trigger's write.
    db.prepare(`UPDATE contributions SET status='resolved',entry_id=?,resolved_at=? WHERE changes()>0 AND status='pending' AND kind=? AND ?<>'archived' AND (id=? OR (${nameColumn} IN (SELECT value FROM json_each(?)) AND NOT EXISTS(SELECT 1 FROM contribution_photos p WHERE p.contribution_id=contributions.id AND p.status IN ('uploading','pending')))) RETURNING id`)
      .bind(entry.id,timestamp,entry.kind,entry.status,input.contributionId??0,JSON.stringify(names)),
    db.prepare("INSERT INTO audit(actor,action,entity_id,created_at) SELECT ?,'resolve_contributions',?,? WHERE changes()>0").bind(actor,entry.id,timestamp),
    ...(approvedPhoto ? [
      db.prepare("UPDATE contribution_photos SET status='adopted' WHERE changes()>0 AND contribution_id=? AND hash=? AND status='pending'").bind(input.contributionId??null,approvedPhoto),
      db.prepare('UPDATE media SET uploaded=1 WHERE changes()>0 AND hash=?').bind(approvedPhoto),
    ] : []),
    // Last, so no changes() gate above reads it. An image requested before this edit still lands on the entry (as a draft to review) instead of being dropped.
    ...(actor === 'admin' ? [db.prepare("UPDATE generation_jobs SET entry_revision=? WHERE entry_id=? AND status='pending' AND entry_revision=? AND EXISTS(SELECT 1 FROM entries WHERE id=? AND revision=?)").bind(input.expectedRevision+1,entry.id,input.expectedRevision,entry.id,input.expectedRevision+1)] : []),
  ]);
  if (!result[0].meta.changes) throw new EntryWriteError(409,'Cette fiche a été modifiée ou existe déjà. Rechargez-la.');
  return {revision:input.expectedRevision+1,resolvedContributions:result[3].results.length};
}
