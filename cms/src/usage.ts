import { DAILY_R2_READS, DAILY_R2_WRITES, MAX_STORAGE_BYTES, MAX_STORED_IMAGES } from './limits';
import { z } from 'zod';

export async function readUsage(db: D1Database, now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const result = await db.batch([
    db.prepare('SELECT operation,used FROM usage_limits WHERE day=?').bind(day),
    db.prepare('SELECT COALESCE(SUM(size),0) AS bytes,COUNT(*) AS images FROM media'),
  ]);
  const storage = z.object({ bytes: z.number(), images: z.number() }).parse(result[1].results[0]);
  const rows = z.array(z.object({ operation: z.string(), used: z.number() })).parse(result[0].results);
  const used = (operation: string) => rows.find(row => row.operation === operation)?.used ?? 0;
  return { today: { read: used('read'), write: used('write') }, storage,
    limits: { dailyReads: DAILY_R2_READS, dailyWrites: DAILY_R2_WRITES, storageBytes: MAX_STORAGE_BYTES, images: MAX_STORED_IMAGES } };
}
