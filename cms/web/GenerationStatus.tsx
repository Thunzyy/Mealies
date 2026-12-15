import { useEffect, useState } from 'react';
import { z } from 'zod';
import { entrySchema } from '../../shared/catalogue-contract/contract';
import { useLang, useT } from './i18n';
import { Button } from './ui/button';

const statusSchema = z.object({
  entry: entrySchema, revision: z.number(),
  job: z.object({
    id: z.string().uuid(), phase: z.enum(['queued', 'running', 'failed', 'completed', 'cancelled']),
    since: z.string(), error: z.string().nullable(),
    position: z.number().optional(), runner: z.enum(['pc', 'server', 'cms']).optional(),
    blocker: z.enum(['disabled', 'offline', 'missingKey']).nullish(), lastSeen: z.string().nullish(),
  }).nullable(),
});
type Snapshot = z.infer<typeof statusSchema>;
type Api = (path: string, options: RequestInit) => Promise<Response>;

export function useGeneration(api: Api, id: string, revision: number) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [pulse, setPulse] = useState(0);
  useEffect(() => {
    setSnapshot(null);
    setUnavailable(false);
    if (!id) return;
    let timer: ReturnType<typeof setTimeout>;
    let pending = false;
    const controller = new AbortController();
    async function read() {
      if (pending || document.hidden || controller.signal.aborted) return;
      clearTimeout(timer);
      pending = true;
      try {
        const response = await api('/api/admin/generations?entryId=' + encodeURIComponent(id), {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        });
        const result = statusSchema.parse(await response.json());
        if (controller.signal.aborted || result.entry.id !== id) return;
        setSnapshot(result);
        setUnavailable(false);
        if (result.job?.phase === 'queued' || result.job?.phase === 'running') {
          timer = setTimeout(read, result.job.blocker ? 8000 : 3000);
        }
      } catch {
        if (controller.signal.aborted) return;
        setUnavailable(true);
        timer = setTimeout(read, 10000);
      } finally { pending = false; }
    }
    void read();
    document.addEventListener('visibilitychange', read);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', read);
    };
  }, [id, revision, pulse]);
  const current = snapshot?.entry.id === id && snapshot.revision >= revision ? snapshot : null;
  const job = current?.job;
  return {
    current, job, unavailable, refresh: () => setPulse(value => value + 1),
    blocked: !!id && (!current || unavailable || job?.phase === 'queued' || job?.phase === 'running' || current.revision !== revision),
  };
}

const errors = {
  codex_failed: 'generation.codex', provider_failed: 'generation.provider', invalid_image: 'generation.invalid',
  timeout: 'generation.timeout', upload_failed: 'generation.upload', relay_disconnected: 'generation.interrupted',
} as const;
const offline = { pc: 'generation.pc', server: 'generation.server', cms: 'generation.cms' } as const;

export function GenerationStatus({ tracking, changed, reload }: {
  tracking: ReturnType<typeof useGeneration>; changed: boolean; reload: () => void;
}) {
  const { current, job, unavailable, refresh } = tracking;
  const t = useT();
  const { lang } = useLang();
  const time = (value: string) => new Date(value).toLocaleString(lang, { dateStyle: 'short', timeStyle: 'short' });
  if (unavailable || changed) return <div className="generation-status" aria-live="polite">
    <strong>{t(changed ? 'generation.changed' : 'generation.unavailable')}</strong>
    <Button type="button" size="sm" variant="outline" onClick={changed ? reload : refresh}>
      {t(changed ? 'settings.reload' : 'common.refresh')}
    </Button>
  </div>;
  if (!current) return <p className="muted" aria-live="polite">{t('generation.checking')}</p>;
  if (!job) return null;
  const { phase, blocker, runner, lastSeen } = job;
  const failure = Object.entries(errors).find(([code]) => code === job.error);
  const title = {
    queued: t('generation.queued', { position: job.position ?? 1 }),
    running: t('generation.running'), failed: t('generation.failed'),
    completed: t('generation.ready'), cancelled: t('generation.cancelled'),
  }[phase];
  const detail = phase === 'failed' ? t(failure?.[1] ?? 'generation.unknown')
    : blocker === 'disabled' ? t('dashboard.relayManual')
    : blocker === 'missingKey' ? t('dashboard.relayMissingKey')
    : blocker === 'offline' && runner ? t(offline[runner]) : '';
  return <div className="generation-status" data-phase={phase} aria-live="polite">
    <strong>{title}</strong>
    <time dateTime={job.since}>{phase === 'queued' || phase === 'failed' ? t('generation.requestedAt', { date: time(job.since) }) : time(job.since)}</time>
    {detail && <span>{detail}</span>}
    {blocker === 'offline' && lastSeen && <time dateTime={lastSeen}>{t('dashboard.relaySeen', { ago: time(lastSeen) })}</time>}
  </div>;
}
