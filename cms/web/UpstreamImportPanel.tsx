import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { useT } from './i18n';
import type { MessageKey } from './locales/fr';
import { abortableSleep, bankOrigin, PUBLIC_BANK_ORIGIN, runUpstreamImport, type ImportTotals } from './upstreamImport';

const reportSchema = z.object({
  imported: z.array(z.string()),
  present: z.number(),
  skipped: z.array(z.object({ id: z.string(), reason: z.enum(['conflict', 'invalid-image', 'unavailable']) })),
  next: z.string().nullable(),
  stopped: z.enum(['rate-limited', 'quota', 'catalogue-full']).nullable(),
});
const stateSchema = z.object({ state: z.object({ draft_revision: z.number(), publication_revision: z.number(), unpublished: z.boolean() }) });
const reasonLabels = { conflict: 'upstream.reason.conflict', 'invalid-image': 'upstream.reason.invalidImage', unavailable: 'upstream.reason.unavailable' } satisfies Record<z.infer<typeof reportSchema>['skipped'][number]['reason'], MessageKey>;
const stoppedLabels = { 'rate-limited': 'upstream.stopped.rateLimited', quota: 'upstream.stopped.quota', 'catalogue-full': 'upstream.stopped.catalogueFull', cancelled: 'upstream.stopped.cancelled' } satisfies Record<NonNullable<ImportTotals['stopped']>, MessageKey>;

/** `onChanged` reloads the catalogue tab, so its next « Publier » sends current revisions. */
export function UpstreamImportPanel({ api, onChanged }: { api: (path: string, options?: RequestInit) => Promise<Response>; onChanged?: () => void }) {
  const [origin, setOrigin] = useState(PUBLIC_BANK_ORIGIN);
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [progress, setProgress] = useState<ImportTotals | null>(null);
  const [result, setResult] = useState<ImportTotals | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const run = useRef<AbortController | null>(null);
  const t = useT();
  // Leaving the panel stops the run after the call in flight.
  useEffect(() => () => run.current?.abort(), []);

  async function start() {
    if (running) return;
    const bank = bankOrigin(origin);
    if (!bank) { setError(t('upstream.invalidOrigin')); return; }
    const controller = new AbortController();
    run.current = controller;
    setRunning(true); setProgress(null); setResult(null); setMessage(''); setError('');
    let imported = 0;
    try {
      const total = await runUpstreamImport(
        async after => reportSchema.parse(await (await api('/api/admin/upstream-import', { method: 'POST', body: JSON.stringify({ origin: bank, after }) })).json()),
        total => { imported = total.imported; setProgress(total); },
        { sleep: abortableSleep, now: Date.now, signal: controller.signal },
      );
      setResult(total);
      if (total.imported < 1) return;
      // Imported entries are ready, like an entry the admin saved: they go live at once, even after a stop.
      try {
        const fresh = stateSchema.parse(await (await api('/api/admin/entries')).json()).state;
        await api('/api/admin/publish', { method: 'POST', body: JSON.stringify({ draftRevision: fresh.draft_revision, publicationRevision: fresh.publication_revision }) });
        setMessage(t('upstream.published'));
      } catch (failure) { setError(failure instanceof Error && failure.message ? failure.message : t('upstream.publishFailed')); }
    } catch (failure) { setError(failure instanceof Error && failure.message ? failure.message : t('upstream.failed')); }
    finally {
      run.current = null; setRunning(false); setStopping(false);
      // Also after a failed run: earlier calls may already have imported entries.
      if (imported > 0) onChanged?.();
    }
  }

  const shown = result ?? progress;
  return <section className="panel upstream-panel">
    <h2>{t('upstream.title')}</h2>
    <label>{t('upstream.origin')}<Input type="url" value={origin} disabled={running} onChange={event => setOrigin(event.target.value.trim())}/></label>
    <div className="actions">
      <Button type="button" disabled={running || !origin} onClick={() => void start()}>{t('upstream.start')}</Button>
      {running && <Button type="button" variant="outline" disabled={stopping} onClick={() => { setStopping(true); run.current?.abort(); }}>{stopping ? t('upstream.stopping') : t('upstream.stop')}</Button>}
    </div>
    {running && <p className="muted" role="status">{progress?.waiting ? t('upstream.waiting', { seconds: progress.waiting }) : t('upstream.running')} {progress ? t('upstream.progress', { imported: progress.imported, present: progress.present }) : ''}</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {shown && !running && <>
      <p role="status">{t('upstream.summary', { imported: shown.imported, present: shown.present, skipped: shown.skipped.length })}</p>
      {shown.stopped && <p className="muted">{t(stoppedLabels[shown.stopped])}</p>}
      {shown.skipped.length > 0 && <ul>{shown.skipped.map(item => <li key={item.id}>{item.id} · {t(reasonLabels[item.reason])}</li>)}</ul>}
    </>}
    {message && <p className="success notice" role="status">{message}</p>}
  </section>;
}
