// Conservative ceilings for this dedicated bucket; other account usage is not included.
export const MAX_STORAGE_BYTES = 5_000_000_000;
export const MAX_STORED_IMAGES = 10_000;
export const DAILY_R2_READS = 100_000;
export const DAILY_R2_WRITES = 1_000;

export async function reserveOperations(db: D1Database, operation: 'read' | 'write', count = 1): Promise<boolean> {
  if (!Number.isSafeInteger(count) || count < 1) return false;
  const limit = operation === 'read' ? DAILY_R2_READS : DAILY_R2_WRITES;
  if (count > limit) return false;
  const result = await db.prepare(`INSERT INTO usage_limits(day,operation,used) VALUES(?,?,?)
    ON CONFLICT(day,operation) DO UPDATE SET used=used+excluded.used WHERE used+excluded.used<=?`)
    .bind(new Date().toISOString().slice(0, 10), operation, count, limit).run();
  return result.meta.changes === 1;
}

export async function reserveImage(db: D1Database, hash: string, width: number, height: number, size: number): Promise<boolean> {
  await db.prepare(`INSERT INTO media(hash,width,height,size,created_at)
    SELECT ?,?,?,?,? WHERE (SELECT COALESCE(SUM(size),0) FROM media)+?<=?
      AND (SELECT COUNT(*) FROM media)<? ON CONFLICT(hash) DO NOTHING`)
    .bind(hash, width, height, size, new Date().toISOString(), size, MAX_STORAGE_BYTES, MAX_STORED_IMAGES).run();
  // Keep reservations after failed uploads: an uncertain write may already exist in R2.
  return Boolean(await db.prepare('SELECT hash FROM media WHERE hash=?').bind(hash).first());
}
