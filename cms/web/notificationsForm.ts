import type { NotificationSettings } from '../src/notifications/settings';
import type { Translate } from './i18n';

export type NotificationsForm = NotificationSettings;
export type NotificationsPayload = { settings: NotificationSettings; password?: string | null };
export type NotificationState = { lastSentAt: string | null; lastError: string | null; lastErrorAt: string | null };

/** Omitting `password` keeps the stored one, `null` clears it, a string replaces it. */
export function toPayload(form: NotificationsForm, passwordDraft: string, clearPassword: boolean): NotificationsPayload {
  if (passwordDraft !== '') return { settings: form, password: passwordDraft } satisfies NotificationsPayload;
  if (clearPassword) return { settings: form, password: null } satisfies NotificationsPayload;
  return { settings: form } satisfies NotificationsPayload;
}

/** Switching security moves the port only while it still holds the other mode's default. */
export function setSecurity(form: NotificationsForm, smtpSecurity: NotificationSettings['smtpSecurity']): NotificationsForm {
  const smtpPort = smtpSecurity === 'tls' && form.smtpPort === 587 ? 465 : smtpSecurity === 'starttls' && form.smtpPort === 465 ? 587 : form.smtpPort;
  return { ...form, smtpSecurity, smtpPort };
}

export function ago(iso: string, now: Date, t: Translate): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return t('time.justNow');
  if (minutes < 60) return t('time.minutesAgo', { count: minutes });
  if (minutes < 1440) return t('time.hoursAgo', { count: Math.floor(minutes / 60) });
  return t('time.daysAgo', { count: Math.floor(minutes / 1440) });
}

/** A failure is worth showing only while no successful send came after it. */
export function currentFailure(state: NotificationState, now: Date, t: Translate): string | null {
  if (!state.lastError || !state.lastErrorAt) return null;
  if (state.lastSentAt && Date.parse(state.lastSentAt) >= Date.parse(state.lastErrorAt)) return null;
  return t('notifications.lastFailure', { ago: ago(state.lastErrorAt, now, t), error: state.lastError });
}

export function passwordPlaceholder(configured: boolean, clearing: boolean, t: Translate): string {
  if (clearing) return t('notifications.passwordWillClear');
  return configured ? '••••••••••••••••' : '';
}
