import { z } from 'zod';
import { normalizeCatalogueName, normalizeToolName } from '../../shared/catalogue-contract/contract';

export class ToolIndexPendingError extends Error { readonly status = 503; }
export class ProposalError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

/** Keep the historical request ID, including its photo and moderation history. */
export async function toolRequestKey(db: D1Database, name: string, language: string) {
  const folded = normalizeToolName(name);
  const [missing, candidates] = await db.batch<{name:string;normalized_name:string;status:string}>([
    db.prepare("SELECT 1 FROM contributions WHERE kind='tool' AND tool_name_key IS NULL AND language=? LIMIT 1").bind(language),
    db.prepare("SELECT name,normalized_name,status FROM contributions WHERE kind='tool' AND tool_name_key=? AND language=?").bind(folded,language),
  ]);
  if (missing.results.length) throw new ToolIndexPendingError('Mise à jour de l’index des ustensiles en cours.');
  const rows = candidates.results;
  let match = rows[0];
  if (rows.length > 1) {
    const exact = normalizeCatalogueName(name);
    const matches = rows.filter(row => normalizeCatalogueName(row.name) === exact);
    if (matches.length !== 1) throw new ProposalError(409, 'request_closed', 'Plusieurs demandes correspondent à cet ustensile.');
    match = matches[0];
  }
  return { folded, stored: match?.normalized_name ?? folded, status: match?.status };
}

/** One bounded administration batch after migration or a rollback to an older Worker. */
export async function indexLegacyToolNames(db: D1Database) {
  const rows = (await db.prepare("SELECT id,name FROM contributions WHERE kind='tool' AND tool_name_key IS NULL ORDER BY id LIMIT 100").all<{id:number;name:string}>()).results;
  if (!rows.length) return 0;
  const keys = rows.map(row => [row.id, normalizeToolName(row.name)]);
  return (await db.prepare(`UPDATE contributions SET tool_name_key=k.value ->> 1 FROM json_each(?) k
    WHERE contributions.id=k.value ->> 0 AND kind='tool' AND tool_name_key IS NULL`).bind(JSON.stringify(keys)).run()).meta.changes;
}

export const contributionStatus = z.enum(['pending', 'resolved', 'rejected']);
const filterSchema = z.enum(['all', 'pending', 'resolved', 'rejected']);
const summarySql = `SELECT COUNT(*) AS total,
  COALESCE(SUM(status='pending'),0) AS pending,
  COALESCE(SUM(status='resolved'),0) AS resolved,
  COALESCE(SUM(status='rejected'),0) AS rejected FROM contributions`;
export async function contributionSummary(db: D1Database) {
  return db.prepare(summarySql).first<{total:number;pending:number;resolved:number;rejected:number}>();
}
export async function contributionList(db: D1Database, url: URL) {
  const status = filterSchema.parse(url.searchParams.get('status') ?? 'all');
  const before = url.searchParams.has('before') ? z.coerce.number().int().positive().parse(url.searchParams.get('before')) : Number.MAX_SAFE_INTEGER;
  const rows = await db.prepare(`SELECT c.id,c.name,c.language,c.kind,c.status,c.created_at,c.entry_id,c.resolved_at,p.status AS photo_status,
    CASE WHEN p.status='pending' AND c.status='pending' THEN p.hash END AS photo_hash FROM contributions c
    LEFT JOIN contribution_photos p ON p.contribution_id=c.id WHERE (?='all' OR c.status=?) AND c.id<? ORDER BY c.id DESC LIMIT 51`)
    .bind(status,status,before).all();
  const items = rows.results.slice(0,50);
  return { items, nextCursor: rows.results.length>50 ? items[items.length-1].id : null };
}
