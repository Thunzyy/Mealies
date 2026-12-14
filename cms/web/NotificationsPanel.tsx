import { useEffect, useMemo, useState } from 'react';
import { z } from 'zod';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { useToast } from './toast';
import { useT } from './i18n';
import { defaultNotificationSettings, notificationSettingsSchema, type NotificationSettings } from '../src/notifications/settings';
import { currentFailure, passwordPlaceholder, setSecurity, toPayload } from './notificationsForm';
import { timeZoneGroups } from './timeZones';

const responseSchema = z.object({
  settings: notificationSettingsSchema,
  passwordConfigured: z.boolean(),
  state: z.object({ lastSentAt: z.string().nullable(), lastError: z.string().nullable(), lastErrorAt: z.string().nullable() }),
  pending: z.object({ names: z.number(), photos: z.number() }),
});
type Loaded = z.infer<typeof responseSchema>;

export function NotificationsPanel({ api }: { api: (path: string, options?: RequestInit) => Promise<Response> }) {
  const [form, setForm] = useState<NotificationSettings>(defaultNotificationSettings);
  const zones = useMemo(() => timeZoneGroups(form.timeZone), [form.timeZone]);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [passwordDraft, setPasswordDraft] = useState('');
  const [clearPassword, setClearPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const notify = useToast();
  const t = useT();
  const [error, setError] = useState('');

  function apply(result: Loaded) {
    setLoaded(result); setForm(result.settings); setPasswordDraft(''); setClearPassword(false);
  }
  async function load() {
    setBusy(true); setError('');
    try { apply(responseSchema.parse(await (await api('/api/admin/notifications')).json())); }
    catch (failure) { setError(failure instanceof Error && failure.message ? failure.message : t('notifications.unavailable')); }
    finally { setBusy(false); }
  }
  useEffect(() => { void load(); }, []);

  const dirty = !!loaded && (JSON.stringify(form) !== JSON.stringify(loaded.settings) || passwordDraft !== '' || clearPassword);
  const set = <K extends keyof NotificationSettings>(key: K, value: NotificationSettings[K]) => setForm(current => ({ ...current, [key]: value }));
  const sendFailure = loaded ? currentFailure(loaded.state, new Date(), t) : null;

  async function save() {
    if (busy || !loaded) return;
    setBusy(true); setError('');
    try {
      apply(responseSchema.parse(await (await api('/api/admin/notifications', { method: 'PUT', body: JSON.stringify(toPayload(form, passwordDraft, clearPassword)) })).json()));
      notify(t('notifications.saved'));
    } catch (failure) { setError(failure instanceof Error && failure.message ? failure.message : t('common.saveFailed')); }
    finally { setBusy(false); }
  }
  async function sendTest() {
    if (busy || dirty) return;
    setBusy(true); setError('');
    try { await api('/api/admin/notifications/test', { method: 'POST' }); notify(t('notifications.testSent')); await refreshState(); }
    catch (failure) { setError(failure instanceof Error && failure.message ? failure.message : t('notifications.sendFailed')); await refreshState(); }
    finally { setBusy(false); }
  }
  /** Only the status lines change after a test; unsaved edits are none since the button is disabled while dirty. */
  async function refreshState() {
    try { setLoaded(responseSchema.parse(await (await api('/api/admin/notifications')).json())); } catch { /* the test outcome is already shown */ }
  }

  return <form className="panel settings-panel" onSubmit={event => { event.preventDefault(); void save(); }}>
    <h2>{t('notifications.title')}</h2>
    {error && <p className="error" role="alert">{error}</p>}
    <fieldset disabled={busy || !loaded}><legend>{t('notifications.delivery')}</legend>
      <label className="checkbox-label"><input type="checkbox" role="switch" checked={form.enabled} onChange={event => set('enabled', event.target.checked)}/>{t('notifications.enabled')}</label>
      <label className={`checkbox-label${form.enabled ? '' : ' is-muted'}`}><input type="radio" name="notification-rhythm" checked={form.rhythm === 'immediate'} onChange={() => set('rhythm', 'immediate')}/>{t('notifications.immediate')}</label>
      <label className={`checkbox-label${form.enabled ? '' : ' is-muted'}`}><input type="radio" name="notification-rhythm" checked={form.rhythm === 'grouped'} onChange={() => set('rhythm', 'grouped')}/>{t('notifications.groupedEvery')} <Input type="number" className="inline-input" min={5} max={1440} aria-label={t('notifications.intervalLabel')} disabled={form.rhythm !== 'grouped'} value={form.intervalMinutes} onChange={event => set('intervalMinutes', Number(event.target.value))}/> {t('notifications.minutes')}</label>
      <label className={`checkbox-label${form.enabled ? '' : ' is-muted'}`}><input type="radio" name="notification-rhythm" checked={form.rhythm === 'daily'} onChange={() => set('rhythm', 'daily')}/>{t('notifications.dailyAt')} <Input type="time" className="inline-input" aria-label={t('notifications.dailyTimeLabel')} disabled={form.rhythm !== 'daily'} value={form.dailyTime} onChange={event => set('dailyTime', event.target.value)}/></label>
      <label>{t('notifications.timeZone')}<select value={form.timeZone} onChange={event => set('timeZone', event.target.value)}>{zones.map(group => <optgroup key={group.region} label={group.region}>{group.zones.map(zone => <option key={zone.value} value={zone.value}>{zone.label}</option>)}</optgroup>)}</select></label>
      <label>{t('notifications.recipient')}<Input type="email" autoComplete="off" value={form.recipient} onChange={event => set('recipient', event.target.value.trim())}/></label>
    </fieldset>
    <fieldset disabled={busy || !loaded}><legend>{t('notifications.smtp')}</legend>
      <label>{t('notifications.fromAddress')}<Input type="email" autoComplete="off" value={form.fromAddress} onChange={event => set('fromAddress', event.target.value.trim())}/></label>
      <label>{t('notifications.fromName')}<Input type="text" maxLength={80} value={form.fromName} onChange={event => set('fromName', event.target.value)}/></label>
      <label>{t('notifications.smtpHost')}<Input type="text" autoComplete="off" spellCheck={false} value={form.smtpHost} onChange={event => set('smtpHost', event.target.value.trim())}/></label>
      <label>{t('notifications.security')}<select value={form.smtpSecurity} onChange={event => setForm(current => setSecurity(current, event.target.value === 'tls' ? 'tls' : 'starttls'))}><option value="tls">TLS (port 465)</option><option value="starttls">STARTTLS (port 587)</option></select></label>
      {form.smtpSecurity === 'starttls' && <p className="muted">{t('notifications.starttlsWarning')}</p>}
      <label>{t('notifications.port')}<Input type="number" min={1} max={65535} value={form.smtpPort} onChange={event => set('smtpPort', Number(event.target.value))}/></label>
      <label>{t('common.username')}<Input type="text" autoComplete="off" value={form.smtpUsername} onChange={event => set('smtpUsername', event.target.value)}/></label>
      <label>{t('common.password')}<Input type="password" autoComplete="new-password" spellCheck={false} value={passwordDraft} placeholder={passwordPlaceholder(!!loaded?.passwordConfigured, clearPassword, t)} aria-description={loaded?.passwordConfigured && !clearPassword ? t('notifications.passwordKept') : undefined} onChange={event => { setPasswordDraft(event.target.value); setClearPassword(false); }}/></label>
      {loaded?.passwordConfigured && <div className="actions"><Button type="button" variant="outline" disabled={clearPassword} onClick={() => { setClearPassword(true); setPasswordDraft(''); }}>{t('notifications.clearPassword')}</Button></div>}
    </fieldset>
    {sendFailure && <p className="error" role="alert">{sendFailure}</p>}
    <div className="actions">
      <Button type="button" variant="outline" disabled={busy || !loaded || dirty} title={dirty ? t('notifications.saveFirst') : undefined} onClick={() => void sendTest()}>{t('notifications.sendTest')}</Button>
      <Button type="submit" disabled={busy || !loaded || !dirty}>{busy ? t('common.working') : t('common.save')}</Button>
    </div>
  </form>;
}
