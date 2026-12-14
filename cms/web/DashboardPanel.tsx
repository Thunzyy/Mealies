import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Button } from './ui/button';
import { UsagePanel } from './UsagePanel';
import { useLang, useT } from './i18n';
import { ago } from './notificationsForm';
import type { MessageKey } from './locales/fr';
import { z } from 'zod';

const stateKey = {
  online: { cms: 'dashboard.relayOnline', executor: 'dashboard.relayOnline' },
  offline: { cms: 'dashboard.relayWaiting', executor: 'dashboard.relayOffline' },
  missingKey: { cms: 'dashboard.relayMissingKey', executor: 'dashboard.relayMissingKey' },
} as const;
const n = z.number();
const taskStatus = z.object({ runner: z.enum(['cms', 'server', 'pc']), state: z.enum(['online', 'offline', 'missingKey']), lastSeen: z.string().nullable(), automatic: z.boolean() });
const overviewSchema = z.object({
  todo: z.object({ pendingContributions: n, photosToReview: n, entriesWithoutImage: n, unpublishedChanges: z.boolean(), mailFailing: z.boolean() }),
  execution: z.object({ analysis: taskStatus, image: taskStatus }),
  catalogue: z.object({ published: n, drafts: n, withoutImage: n, resolved30d: n, generationsToday: n, analysesToday: n }),
  activity: z.array(z.object({ day: z.string(), received: n })),
});
type Overview = z.infer<typeof overviewSchema>;
class InvalidOverview extends Error {}

type Target = 'catalogue' | 'contributions' | 'settings';

export function DashboardPanel({ api, openTab }: { api: (path: string, options?: RequestInit) => Promise<Response>; openTab: (tab: Target) => void }) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const t = useT();
  const { lang } = useLang();
  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    api('/api/admin/overview')
      .then(async response => {
        const parsed = overviewSchema.safeParse(await response.json().catch(() => null));
        if (!parsed.success) throw new InvalidOverview();
        return parsed.data;
      })
      .then(value => { if (active) setData(value); })
      .catch(reason => { if (active) setError(reason instanceof Error && !(reason instanceof InvalidOverview) && !(reason instanceof SyntaxError) && reason.message ? reason.message : t('dashboard.failed')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refresh]);
  const num = (value: number) => value.toLocaleString(lang);
  const [publishing, setPublishing] = useState(false);
  const republish = () => { setPublishing(true); setError(''); api('/api/admin/republish', { method: 'POST' }).then(() => setRefresh(value => value + 1)).catch(reason => setError(reason instanceof Error && reason.message ? reason.message : t('dashboard.failed'))).finally(() => setPublishing(false)); };
  const rows: { label: MessageKey; count: number; target: Target; plain?: boolean; action?: () => void }[] = data ? [
    { label: 'dashboard.pending', count: data.todo.pendingContributions, target: 'contributions' },
    { label: 'dashboard.photos', count: data.todo.photosToReview, target: 'contributions' },
    { label: 'dashboard.noImage', count: data.todo.entriesWithoutImage, target: 'catalogue' },
    { label: 'dashboard.unpublished', count: Number(data.todo.unpublishedChanges), target: 'catalogue', plain: true, action: republish },
    { label: 'dashboard.mail', count: Number(data.todo.mailFailing), target: 'settings', plain: true },
  ] : [];
  const todo = rows.filter(item => item.count > 0);
  const stats: [MessageKey, number][] = data ? [
    ['dashboard.published', data.catalogue.published],
    ['dashboard.drafts', data.catalogue.drafts],
    ['dashboard.withoutImage', data.catalogue.withoutImage],
  ] : [];
  const split = data !== null && (data.execution.analysis.runner !== data.execution.image.runner || data.execution.analysis.state !== data.execution.image.state);
  const runnerLabel = { cms: 'dashboard.runnerCms', server: 'dashboard.runnerServer', pc: 'dashboard.runnerPc' } as const;
  const cards = data ? (split ? [['analysis', 'dashboard.taskAnalysis'], ['image', 'dashboard.taskImage']] as const : [['image', null]] as const).map(([task, label]) => ({
    task, status: data.execution[task], title: label ? `${t(label)} · ${t(runnerLabel[data.execution[task].runner])}` : t(runnerLabel[data.execution[task].runner]),
  })) : [];
  const peak = data ? Math.max(1, ...data.activity.map(day => day.received)) : 1;
  const received = data ? data.activity.reduce((sum, day) => sum + day.received, 0) : 0;
  const dayLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString(lang, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return <div className="dashboard" aria-busy={loading}>
    {data && <div className="relay-cards">{cards.map(card => <section key={card.task} className={`relay-status ${card.status.state === 'online' ? 'is-online' : 'is-offline'}`} role="status" aria-label={card.title}>
      <div className="relay-text"><span className="relay-title">{card.title}</span><strong>{t(stateKey[card.status.state][card.status.runner === 'cms' ? 'cms' : 'executor'])}</strong></div>
      <div className="relay-meta"><span>{card.status.lastSeen ? t('dashboard.relaySeen', { ago: ago(card.status.lastSeen, new Date(), t) }) : t('dashboard.relayNever')}</span>{!card.status.automatic && <span>{t('dashboard.relayManual')}</span>}</div>
    </section>)}</div>}
    <section className="dash-section"><div className="dash-heading"><h2>{t('dashboard.todo')}</h2><Button variant="outline" disabled={loading} onClick={() => setRefresh(value => value + 1)}>{loading ? t('common.refreshing') : t('common.refresh')}</Button></div>
      {error && <p role="alert" className="error">{error}</p>}
      {!data && !error && <p role="status" className="muted">{t('dashboard.loading')}</p>}
      {data && (todo.length === 0 ? <p role="status" className="dash-card dash-empty">{t('dashboard.nothing')}</p>
        : <ul className="dash-card todo-list">{todo.map(item => <li key={item.label}><button type="button" className="todo-row" disabled={publishing} onClick={() => item.action ? item.action() : openTab(item.target)}>
          <strong className="todo-count">{item.plain ? '' : num(item.count)}</strong><span>{t(item.label)}</span><ChevronRight size={16} aria-hidden="true"/></button></li>)}</ul>)}
    </section>
    {data && <>
      <section className="dash-section"><div className="dash-heading"><h2>{t('dashboard.catalogue')}</h2></div>
        <dl className="tile-grid">{stats.map(([label, value]) => <div className="tile" key={label}><dt>{t(label)}</dt><dd>{num(value)}</dd></div>)}</dl>
      </section>
      <section className="dash-section"><div className="dash-heading"><h2>{t('dashboard.activity')}</h2><p className="dash-summary">{t('dashboard.activitySummary', { received: num(received), resolved: num(data.catalogue.resolved30d) })}</p></div>
        <div className="dash-card usage-chart" role="group" aria-label={t('dashboard.activity')}><div className="chart-bars">{data.activity.map(day => <div className="chart-day" key={day.day}><meter min={0} max={peak} value={day.received} aria-label={t('dashboard.dayReceived', { day: dayLabel(day.day), count: num(day.received) })} title={t('dashboard.dayReceived', { day: dayLabel(day.day), count: num(day.received) })}/></div>)}</div>
          <div className="chart-axis"><span>{data.activity[0] && dayLabel(data.activity[0].day)}</span><span>{data.activity.length > 0 && dayLabel(data.activity.at(-1)!.day)}</span></div></div>
      </section>
    </>}
    <section className="dash-section"><div className="dash-heading"><h2>{t('dashboard.resources')}</h2></div>
      <UsagePanel refreshKey={refresh} daily={data ? [
        { title: t('dashboard.generations'), used: data.catalogue.generationsToday },
        { title: t('dashboard.analyses'), used: data.catalogue.analysesToday },
      ] : []}/>
    </section>
  </div>;
}
