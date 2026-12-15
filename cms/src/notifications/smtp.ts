import { LogLevel, WorkerMailer, type WorkerMailerOptions } from 'worker-mailer';
import { mailSender, type NotificationSettings } from './settings';

export type MailSender = (settings: NotificationSettings, password: string | null, mail: { subject: string; text: string; html?: string }) => Promise<void>;

// worker-mailer sends both bodies as multipart/alternative when HTML is supplied.
export const sendWithWorkerMailer: MailSender = async (settings, password, mail) => {
  const options: WorkerMailerOptions = {
    host: settings.smtpHost,
    port: settings.smtpPort,
    secure: settings.smtpSecurity === 'tls',
    startTls: settings.smtpSecurity === 'starttls',
    authType: ['plain', 'login'],
    socketTimeoutMs: 10_000,
    responseTimeoutMs: 15_000,
    logLevel: LogLevel.NONE,
  };
  if (settings.smtpUsername !== '') options.credentials = { username: settings.smtpUsername, password: password ?? '' };
  await WorkerMailer.send(options, {
    from: mailSender(settings),
    to: settings.recipient,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
  });
};
