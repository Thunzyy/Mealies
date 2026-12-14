import { z } from 'zod';
import { isComplete, notificationSettingsSchema } from './settings';
import { loadNotificationSettings, loadNotificationState, loadPendingRequests, markPendingNotified, saveNotificationSettings } from './store';
import { redact } from './run';
import type { MailSender } from './smtp';

const MAX_BODY = 8000;
const INCOMPLETE = 'Complétez le destinataire, l’expéditeur et le serveur SMTP.';
const json = (value: Parameters<typeof JSON.stringify>[0], status = 200) => Response.json(value, { status });

// Printable ASCII (spaces allowed): the password never reaches a response, but SMTP AUTH needs plain characters.
const passwordSchema = z.string().regex(/^[\x20-\x7e]{1,400}$/);
const updateSchema = z.strictObject({ settings: notificationSettingsSchema, password: passwordSchema.nullable().optional() });

async function payload(db: D1Database) {
  const [{ settings, passwordConfigured, password }, state, pending] = await Promise.all([loadNotificationSettings(db), loadNotificationState(db), loadPendingRequests(db)]);
  return {
    settings,
    passwordConfigured,
    state: {
      lastSentAt: state.lastSentAt,
      lastError: state.lastError === null ? null : redact(state.lastError, password),
      lastErrorAt: state.lastErrorAt,
    },
    pending: { names: pending.filter(item => item.kind === 'name').length, photos: pending.filter(item => item.kind === 'photo').length },
  };
}

export async function notificationRoutes(request: Request, env: { DB: D1Database }, actor: 'admin' | 'automation', send: MailSender): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  if (path !== '/api/admin/notifications' && path !== '/api/admin/notifications/test') return null;
  if (actor !== 'admin') return json({ error: 'Administration requise.' }, 403);
  const db = env.DB;
  if (path === '/api/admin/notifications' && request.method === 'GET') return json(await payload(db));
  if (path === '/api/admin/notifications' && request.method === 'PUT') {
    if (Number(request.headers.get('Content-Length')) > MAX_BODY) return json({ error: 'Corps trop volumineux.' }, 413);
    const text = await request.text();
    if (text.length > MAX_BODY) return json({ error: 'Corps trop volumineux.' }, 413);
    let parsed: z.ZodSafeParseResult<z.infer<typeof updateSchema>>;
    try { parsed = updateSchema.safeParse(JSON.parse(text)); } catch { return json({ error: 'Données invalides.' }, 400); }
    if (!parsed.success) return json({ error: 'Données invalides.' }, 400);
    const { settings, password } = parsed.data;
    if (settings.enabled && !isComplete(settings)) return json({ error: INCOMPLETE }, 400);
    const before = await loadNotificationSettings(db);
    // Turning notifications on must not announce the existing backlog. Mark first: if marking fails nothing is
    // enabled and a retry still sees the flip; if the save fails afterwards, some backlog is merely skipped.
    if (settings.enabled && !before.settings.enabled) await markPendingNotified(db, new Date().toISOString());
    await saveNotificationSettings(db, settings, password);
    return json(await payload(db));
  }
  if (path === '/api/admin/notifications/test' && request.method === 'POST') {
    const { settings, password } = await loadNotificationSettings(db);
    if (!isComplete(settings)) return json({ error: INCOMPLETE }, 400);
    try {
      await send(settings, password, { subject: 'Mealie CMS : e-mail de test', text: 'Les notifications du CMS fonctionnent.' });
    } catch (error) {
      return json({ error: redact(error instanceof Error ? error.message : 'Envoi impossible.', password).slice(0, 300) }, 502);
    }
    return json({ sent: true });
  }
  return null;
}
