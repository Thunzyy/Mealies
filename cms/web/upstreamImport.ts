import type { ImportReport } from '../src/upstream-import';
import { catalogueOrigin } from '../../shared/catalogue-contract/origin';

/** The public bank: a public R2 bucket mirroring the published catalogue, separate from any CMS. */
export const PUBLIC_BANK_ORIGIN = 'https://mealie-bank.pgnrd.fr';

/** One batch call (five images) every 30 s stays within the bank's 10 imported images per minute. */
export const CALL_INTERVAL_MS = 30_000;
/** The bank's limit window: after a 429, wait it out before resuming. */
export const RATE_LIMIT_PAUSE_MS = 60_000;

export type ImportTotals = {
  imported: number;
  present: number;
  skipped: ImportReport['skipped'];
  stopped: ImportReport['stopped'] | 'cancelled';
  finished: boolean;
  /** Seconds left before resuming after a rate limit, or null while not waiting. */
  waiting: number | null;
};

export type ImportPacing = {
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  now: () => number;
  /** Aborting stops the run after the call in flight, or ends a pause at once. */
  signal: AbortSignal;
};

/** The import route wants a bare https origin; accept a typed host or a trailing slash. */
export function bankOrigin(input: string): string | null {
  const value = input.trim();
  if (!value) return null;
  return catalogueOrigin(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`);
}

/** Resolves after `ms`, or as soon as `signal` aborts. */
export function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    if (signal.aborted) { resolve(); return; }
    const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

export async function runUpstreamImport(call: (after: string | null) => Promise<ImportReport>, onProgress: (total: ImportTotals) => void, pacing: ImportPacing): Promise<ImportTotals> {
  const total: ImportTotals = { imported: 0, present: 0, skipped: [], stopped: null, finished: false, waiting: null };
  const report = () => onProgress({ ...total, skipped: [...total.skipped] });
  const cancelled = () => { total.stopped = 'cancelled'; total.waiting = null; return total; };
  let after: string | null = null;
  let lastStart: number | null = null;
  for (;;) {
    if (lastStart !== null) {
      const remaining = lastStart + CALL_INTERVAL_MS - pacing.now();
      if (remaining > 0) await pacing.sleep(remaining, pacing.signal);
      if (pacing.signal.aborted) return cancelled();
    }
    lastStart = pacing.now();
    const page = await call(after);
    total.imported += page.imported.length;
    total.present += page.present;
    total.skipped = [...total.skipped, ...page.skipped];
    total.stopped = page.stopped;
    total.finished = page.next === null && page.stopped === null;
    if (pacing.signal.aborted && !total.finished) { report(); return cancelled(); }
    if (page.stopped === 'rate-limited') {
      for (let left = RATE_LIMIT_PAUSE_MS / 1000; left > 0; left--) {
        total.waiting = left; report();
        await pacing.sleep(1000, pacing.signal);
        if (pacing.signal.aborted) return cancelled();
      }
      total.waiting = null; total.stopped = null;
      after = page.next;
      continue;
    }
    report();
    if (page.next === null || page.stopped !== null) return total;
    after = page.next;
  }
}
