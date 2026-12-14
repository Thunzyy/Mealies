import { z } from 'zod';

const emailOrEmpty = z.union([z.literal(''), z.email().max(320)]);
const hostOrEmpty = z.union([z.literal(''), z.hostname().max(253)]);

const hasNoControlCharacters = (value: string): boolean => [...value].every(char => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127);

function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export const notificationSettingsSchema = z.strictObject({
  enabled: z.boolean(),
  rhythm: z.enum(['immediate', 'grouped', 'daily']),
  intervalMinutes: z.number().int().min(5).max(1440),
  dailyTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  timeZone: z.string().min(1).refine(isValidTimeZone, 'Invalid time zone'),
  recipient: emailOrEmpty,
  fromAddress: emailOrEmpty,
  // Optional. worker-mailer quotes the name without escaping, so a quote or a backslash could break the From header.
  fromName: z.string().max(80).refine(hasNoControlCharacters, 'Control characters are not allowed')
    .refine(value => !/["\\]/.test(value), 'Quotes and backslashes are not allowed'),
  smtpHost: hostOrEmpty,
  smtpPort: z.number().int().min(1).max(65535).refine(port => port !== 25, 'Port 25 is not supported'),
  smtpSecurity: z.enum(['tls', 'starttls']),
  smtpUsername: z.string().max(320).refine(hasNoControlCharacters, 'Control characters are not allowed'),
});

export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;

export const defaultNotificationSettings: NotificationSettings = {
  enabled: false,
  rhythm: 'grouped',
  intervalMinutes: 15,
  dailyTime: '08:00',
  timeZone: 'Europe/Paris',
  recipient: '',
  fromAddress: '',
  fromName: 'Mealie CMS',
  smtpHost: '',
  // Implicit TLS by default: worker-mailer sends the password in clear text when a server does not offer STARTTLS.
  smtpPort: 465,
  smtpSecurity: 'tls',
  smtpUsername: '',
};

/** worker-mailer writes `"name" <email>` without escaping, and only the address when the name is empty. */
export function mailSender(settings: NotificationSettings): { name?: string; email: string } {
  return settings.fromName === '' ? { email: settings.fromAddress } : { name: settings.fromName, email: settings.fromAddress };
}

export function isComplete(settings: NotificationSettings): boolean {
  return settings.recipient !== '' && settings.fromAddress !== '' && settings.smtpHost !== '';
}
