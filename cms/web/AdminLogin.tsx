import { useEffect, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { LanguageSwitch, useT } from './i18n';

const statusSchema = z.object({ configured: z.boolean(), email: z.string().nullable(), setupAuthorized: z.boolean(), access: z.boolean().optional() });
/** Throws the Worker's message, or an empty message the caller replaces with its own wording. */
export async function authRequest(action: string, value?: {email:string;password:string}, key?: string) {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (key) headers.set('Authorization', `Bearer ${key}`);
  const response = await fetch(`/api/admin/auth/${action}`, {
    method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers,
    body: JSON.stringify(value ?? {}),
  });
  if (!response.ok) {
    const error = z.object({ error: z.string() }).safeParse(await response.json());
    throw new Error(error.success ? error.data.error : '');
  }
  return response;
}
export function AdminLogin({ children }: { children: (email: string, loggedOut: () => void) => ReactNode }) {
  const [status, setStatus] = useState<z.infer<typeof statusSchema> | null>(null);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const t = useT();
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    fetch('/api/admin/auth/status', { credentials: 'same-origin', cache: 'no-store', signal: controller.signal })
      .then(async response => { if (!response.ok) throw new Error(); return statusSchema.parse(await response.json()); })
      .then(setStatus).catch(() => { if (!controller.signal.aborted) setError(t('login.statusFailed')); });
    return () => controller.abort();
  }, [retry]);
  useEffect(() => {
    if (!status?.email || status.access) return;
    const controller = new AbortController();
    let next = 0;
    const activity = (event: Event) => {
      if (!event.isTrusted || document.hidden || Date.now() < next) return;
      next = Date.now() + 60_000;
      void fetch('/api/admin/auth/activity', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
      }).then(response => {
        if (response.status === 401 && !controller.signal.aborted) {
          setStatus({ configured: true, email: null, setupAuthorized: false });
        }
      }).catch(() => { next = 0; });
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    for (const event of events) window.addEventListener(event, activity, { passive: true });
    return () => {
      controller.abort();
      for (const event of events) window.removeEventListener(event, activity);
    };
  }, [status]);
  // Signed in by Cloudflare Access: only Access can end that session.
  if (status?.email) return children(status.email, () => status.access ? location.assign('/cdn-cgi/access/logout') : setStatus({ configured: true, email: null, setupAuthorized: false }));
  const setup = status && !status.configured;
  const authorize = setup && !status.setupAuthorized;
  return <main className="login"><div className="login-lang"><LanguageSwitch/></div><div className="brand"><img className="brand-logo" src="/logo.png" alt="" width={32} height={32}/><span>{t('login.brand')}</span></div>
    {setup && <h1>{t('login.setupTitle')}</h1>}
    {!status ? <><p role="status">{error || t('login.restoring')}</p>{error && <Button onClick={() => setRetry(value => value + 1)}>{t('login.retry')}</Button>}</> :
      <form aria-busy={busy} onSubmit={event => {
        event.preventDefault(); if (busy) return; setBusy(true); setError('');
        void (async () => {
          if (authorize) {
            await authRequest('authorize', undefined, key); setKey(''); setStatus({ ...status, setupAuthorized: true }); return;
          }
          if (setup && password !== confirmation) throw new Error(t('login.passwordsDiffer'));
          const response = await authRequest(setup ? 'setup' : 'login', { email: email.trim(), password });
          const result = z.object({email:z.string()}).parse(await response.json());
          setPassword(''); setConfirmation(''); setStatus({ configured: true, email: result.email, setupAuthorized: false });
        })().catch(failure => setError(failure instanceof Error && failure.message ? failure.message : t('login.unavailable'))).finally(() => setBusy(false));
      }}>
        {authorize ? <><label>{t('login.adminKey')}<Input type="password" autoComplete="off" value={key} onChange={event => setKey(event.target.value)} disabled={busy} required/></label></> : <>
          <label>{t('common.username')}<Input type="text" name="email" autoComplete="username" spellCheck={false} autoCapitalize="none" maxLength={254} value={email} onChange={event => setEmail(event.target.value)} disabled={busy} required/></label>
          <label>{t('common.password')}<Input type="password" name="password" autoComplete={setup ? 'new-password' : 'current-password'} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} disabled={busy} required/></label>
          {setup && <label>{t('login.confirmPassword')}<Input type="password" name="confirmation" autoComplete="new-password" maxLength={128} value={confirmation} onChange={event => setConfirmation(event.target.value)} disabled={busy} required/></label>}
        </>}
        <Button disabled={busy} className="primary">{busy ? t('login.wait') : authorize ? t('login.continue') : setup ? t('login.createAccount') : t('login.signIn')}</Button>
        {error && <p role="alert" className="login-error">{error}</p>}
      </form>}
  </main>;
}
