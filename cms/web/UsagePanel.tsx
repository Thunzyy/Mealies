import { useEffect, useState } from 'react';
import { z } from 'zod';
import { Badge } from './ui/badge';
import { useLang, useT, type Lang, type Translate } from './i18n';

const schema = z.object({
  today: z.object({ read: z.number(), write: z.number() }),
  storage: z.object({ bytes: z.number(), images: z.number() }),
  limits: z.object({ dailyReads: z.number(), dailyWrites: z.number(), storageBytes: z.number(), images: z.number() }),
});
type Format = (n: number) => string;
type Formatters = { num: Format; bytes: Format };
function formatters(lang: Lang, t: Translate): Formatters {
  const decimal = (n: number) => n.toLocaleString(lang, { maximumFractionDigits: 2 });
  return {
    num: n => n.toLocaleString(lang),
    bytes: n => n >= 1e9 ? t('usage.gigabytes', { value: decimal(n / 1e9) }) : t('usage.megabytes', { value: decimal(n / 1e6) }),
  };
}
function Quota({ title, used, limit, format }: { title: string; used: number; limit?: number; format?: Format }) {
  const t = useT();
  const { num } = formatters(useLang().lang, t);
  const show = format ?? num;
  if (limit === undefined) return <article className="quota"><div className="quota-label">{title}</div><strong>{show(used)}</strong></article>;
  const percent = limit > 0 ? used / limit * 100 : 0;
  return <article className="quota"><div className="quota-label">{title}{percent >= 80 && <Badge variant={percent >= 100 ? 'destructive' : 'warning'}>{percent >= 100 ? t('usage.blocked') : t('usage.watch')}</Badge>}</div>
    <strong>{show(used)} <small>/ {show(limit)}</small></strong><meter aria-label={title} min={0} max={Math.max(limit, 1)} value={Math.min(used, limit)} low={limit * .8} high={limit * .95} optimum={0}/>
    <p>{t('usage.left', { left: show(Math.max(0, limit - used)) })}</p></article>;
}
export type DailyQuota = { title: string; used: number; limit?: number };
export function UsagePanel({ refreshKey, daily }: { refreshKey: number; daily: readonly DailyQuota[] }) {
  const [data, setData] = useState<z.infer<typeof schema> | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const t = useT();
  const { lang } = useLang();
  const { bytes } = formatters(lang, t);
  useEffect(() => {
    const controller = new AbortController(); let active = true;
    setLoading(true); setError('');
    const timeout = setTimeout(() => controller.abort(), 15000);
    fetch('/api/admin/usage', { credentials: 'same-origin', cache: 'no-store', signal: controller.signal })
      .then(async response => { if (!response.ok) throw new Error(); return schema.parse(await response.json()); })
      .then(value => { if (active) setData(value); })
      .catch(() => { if (active) setError(t('usage.refreshFailed')); })
      .finally(() => { clearTimeout(timeout); if (active) setLoading(false); });
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [refreshKey]);
  return <div aria-busy={loading}>
    {error && <p role="alert" className="error">{error}</p>}
    {!data && !error && <p role="status">{t('usage.loading')}</p>}
    {data && <>
      <div className="tile-grid quota-grid">{daily.map(item => <Quota key={item.title} {...item}/>)}<Quota title={t('usage.readsToday')} used={data.today.read} limit={data.limits.dailyReads}/><Quota title={t('usage.writesToday')} used={data.today.write} limit={data.limits.dailyWrites}/><Quota title={t('usage.storage')} used={data.storage.bytes} limit={data.limits.storageBytes} format={bytes}/><Quota title={t('usage.images')} used={data.storage.images} limit={data.limits.images}/></div>
      <a className="usage-link" href="https://dash.cloudflare.com/" target="_blank" rel="noreferrer">{t('usage.cloudflare')}</a>
    </>}
  </div>;
}
