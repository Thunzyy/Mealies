import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultNotificationSettings, isComplete, mailSender, notificationSettingsSchema, type NotificationSettings } from '../src/notifications/settings';
import { decide, localClock, needsWork, type NotificationState } from '../src/notifications/policy';
import { composeMail, type PendingRequest } from '../src/notifications/compose';

const settings = (patch: Partial<NotificationSettings> = {}): NotificationSettings => ({ ...defaultNotificationSettings, enabled: true, ...patch });
const idle: NotificationState = { lastSentAt: null, lastDailyDate: null, consecutiveFailures: 0, lastAttemptAt: null, dirty: true };
const state = (patch: Partial<NotificationState> = {}): NotificationState => ({ ...idle, ...patch });
const NOW = new Date('2026-06-10T10:00:00Z');
const minutesAgo = (minutes: number): string => new Date(NOW.getTime() - minutes * 60_000).toISOString();

test('immediate sends only with new requests', () => {
  const s = settings({ rhythm: 'immediate' });
  assert.deepEqual(decide({ settings: s, state: idle, now: NOW, pendingTotal: 3, newCount: 0 }), { send: false });
  const result = decide({ settings: s, state: idle, now: NOW, pendingTotal: 3, newCount: 1 });
  assert.equal(result.send && result.reason, 'immediate');
});

test('grouped waits for the interval', () => {
  const s = settings({ rhythm: 'grouped', intervalMinutes: 15 });
  const input = { settings: s, now: NOW, pendingTotal: 2, newCount: 2 };
  assert.equal(decide({ ...input, state: state({ lastSentAt: minutesAgo(10) }) }).send, false);
  assert.equal(decide({ ...input, state: state({ lastSentAt: minutesAgo(16) }) }).send, true);
  assert.equal(decide({ ...input, state: idle }).send, true);
  assert.equal(decide({ ...input, state: state({ lastSentAt: minutesAgo(60) }), newCount: 0 }).send, false);
});

test('never sends with nothing pending', () => {
  for (const rhythm of ['immediate', 'grouped', 'daily'] as const) {
    assert.deepEqual(decide({ settings: settings({ rhythm }), state: idle, now: NOW, pendingTotal: 0, newCount: 0 }), { send: false });
  }
});

test('daily sends once per local date', () => {
  const s = settings({ rhythm: 'daily', dailyTime: '08:00', timeZone: 'Europe/Paris' });
  const before = new Date('2026-06-10T05:59:00Z');
  const at = new Date('2026-06-10T06:00:00Z');
  assert.equal(decide({ settings: s, state: idle, now: before, pendingTotal: 2, newCount: 0 }).send, false);
  assert.deepEqual(decide({ settings: s, state: idle, now: at, pendingTotal: 2, newCount: 0 }), { send: true, reason: 'daily', localDate: '2026-06-10' });
  const done = state({ lastDailyDate: '2026-06-10' });
  assert.equal(decide({ settings: s, state: done, now: at, pendingTotal: 2, newCount: 0 }).send, false);
  assert.equal(decide({ settings: { ...s, dailyTime: '07:00' }, state: done, now: at, pendingTotal: 2, newCount: 0 }).send, false);
  assert.equal(decide({ settings: { ...s, dailyTime: '01:00', timeZone: 'America/New_York' }, state: done, now: at, pendingTotal: 2, newCount: 0 }).send, false);
  assert.equal(decide({ settings: { ...s, dailyTime: '01:00', timeZone: 'America/New_York' }, state: idle, now: at, pendingTotal: 2, newCount: 0 }).send, true);
  const next = new Date('2026-06-11T06:00:00Z');
  assert.equal(decide({ settings: s, state: done, now: next, pendingTotal: 2, newCount: 0 }).send, true);
});

test('backoff after three failures', () => {
  const s = settings({ rhythm: 'immediate' });
  const input = { settings: s, now: NOW, pendingTotal: 1, newCount: 1 };
  assert.equal(decide({ ...input, state: state({ consecutiveFailures: 3, lastAttemptAt: minutesAgo(10) }) }).send, false);
  assert.equal(decide({ ...input, state: state({ consecutiveFailures: 3, lastAttemptAt: minutesAgo(16) }) }).send, true);
  assert.equal(decide({ ...input, state: state({ consecutiveFailures: 2, lastAttemptAt: minutesAgo(1) }) }).send, true);
});

test('needsWork skips clean immediate and grouped runs', () => {
  assert.equal(needsWork(settings({ rhythm: 'immediate' }), state({ dirty: false }), NOW), false);
  assert.equal(needsWork(settings({ rhythm: 'immediate' }), state({ dirty: true }), NOW), true);
  const grouped = settings({ rhythm: 'grouped', intervalMinutes: 15 });
  assert.equal(needsWork(grouped, state({ dirty: false, lastSentAt: minutesAgo(60) }), NOW), false);
  assert.equal(needsWork(grouped, state({ dirty: true, lastSentAt: minutesAgo(10) }), NOW), false);
  assert.equal(needsWork(grouped, state({ dirty: true, lastSentAt: minutesAgo(16) }), NOW), true);
  assert.equal(needsWork(grouped, state({ dirty: true }), NOW), true);
});

test('needsWork waits for the daily time and skips a day already sent, dirty or not', () => {
  const daily = settings({ rhythm: 'daily', dailyTime: '08:00', timeZone: 'Europe/Paris' });
  assert.equal(needsWork(daily, state({ dirty: true }), new Date('2026-06-10T05:59:00Z')), false);
  assert.equal(needsWork(daily, state({ dirty: false }), new Date('2026-06-10T06:00:00Z')), true);
  assert.equal(needsWork(daily, state({ dirty: true, lastDailyDate: '2026-06-10' }), new Date('2026-06-10T06:00:00Z')), false);
  assert.equal(needsWork(daily, state({ dirty: false, lastDailyDate: '2026-06-10' }), new Date('2026-06-11T06:00:00Z')), true);
});

test('needsWork honours the failure backoff', () => {
  const immediate = settings({ rhythm: 'immediate' });
  assert.equal(needsWork(immediate, state({ consecutiveFailures: 3, lastAttemptAt: minutesAgo(10) }), NOW), false);
  assert.equal(needsWork(immediate, state({ consecutiveFailures: 3, lastAttemptAt: minutesAgo(16) }), NOW), true);
  assert.equal(needsWork(settings({ rhythm: 'daily', dailyTime: '08:00', timeZone: 'UTC' }), state({ consecutiveFailures: 3, lastAttemptAt: minutesAgo(1) }), NOW), false);
});

test('localClock follows the zone around DST', () => {
  assert.deepEqual(localClock(new Date('2026-03-29T01:30:00Z'), 'Europe/Paris'), { date: '2026-03-29', time: '03:30' });
  assert.deepEqual(localClock(new Date('2026-03-29T00:30:00Z'), 'Europe/Paris'), { date: '2026-03-29', time: '01:30' });
  assert.deepEqual(localClock(new Date('2026-06-10T22:30:00Z'), 'Europe/Paris'), { date: '2026-06-11', time: '00:30' });
});

test('settings schema validates shapes and completeness', () => {
  const full = { ...defaultNotificationSettings, recipient: 'a@example.com', fromAddress: 'b@example.com', smtpHost: 'smtp.example.com' };
  assert.equal(notificationSettingsSchema.safeParse(defaultNotificationSettings).success, true);
  assert.equal(notificationSettingsSchema.safeParse(full).success, true);
  assert.equal(notificationSettingsSchema.safeParse({ ...full, smtpPort: 25 }).success, false);
  assert.equal(notificationSettingsSchema.safeParse({ ...full, smtpPort: 465 }).success, true);
  assert.equal(notificationSettingsSchema.safeParse({ ...full, intervalMinutes: 4 }).success, false);
  assert.equal(notificationSettingsSchema.safeParse({ ...full, intervalMinutes: 1441 }).success, false);
  assert.equal(notificationSettingsSchema.safeParse({ ...full, timeZone: 'Mars/Base' }).success, false);
  assert.equal(notificationSettingsSchema.safeParse({ ...full, dailyTime: '24:00' }).success, false);
  assert.equal(notificationSettingsSchema.safeParse({ ...full, recipient: 'nope' }).success, false);
  assert.equal(notificationSettingsSchema.safeParse({ ...full, extra: 1 }).success, false);
  for (const bad of ['X\r\nBcc: a@b', 'X\nY', 'X\tY', 'X\u007fY', 'X\u0000Y']) {
    assert.equal(notificationSettingsSchema.safeParse({ ...full, fromName: bad }).success, false, `fromName ${JSON.stringify(bad)}`);
    assert.equal(notificationSettingsSchema.safeParse({ ...full, smtpUsername: bad }).success, false, `smtpUsername ${JSON.stringify(bad)}`);
    assert.equal(notificationSettingsSchema.safeParse({ ...full, smtpHost: bad }).success, false, `smtpHost ${JSON.stringify(bad)}`);
  }
  assert.equal(notificationSettingsSchema.safeParse({ ...full, fromName: 'Café Mealie', smtpUsername: 'user@example.com' }).success, true);
  assert.equal(isComplete(full), true);
  assert.equal(isComplete({ ...full, smtpHost: '' }), false);
  assert.equal(isComplete(defaultNotificationSettings), false);
  assert.deepEqual(
    { ...defaultNotificationSettings },
    { enabled: false, rhythm: 'grouped', intervalMinutes: 15, dailyTime: '08:00', timeZone: 'Europe/Paris', recipient: '', fromAddress: '', fromName: 'Mealie CMS', smtpHost: '', smtpPort: 465, smtpSecurity: 'tls', smtpUsername: '' },
  );
});

const request = (id: number, patch: Partial<PendingRequest> = {}): PendingRequest => ({ contributionId: id, kind: 'name', itemKind: 'food', name: `Aliment ${id}`, language: 'fr', createdAt: '2026-06-10T09:00:00Z', ...patch });
const mail = (newRequests: readonly PendingRequest[], cmsOrigin: string | null = 'https://cms.example.com', totals = { names: 4, photos: 2 }) =>
  composeMail({ newRequests, totals, cmsOrigin });

test('compose subjects are singular or plural', () => {
  assert.equal(mail([request(1)]).subject, 'Mealie CMS : 1 nouvelle demande');
  assert.equal(mail([request(1), request(2)]).subject, 'Mealie CMS : 2 nouvelles demandes');
  assert.equal(mail([], null, { names: 1, photos: 0 }).subject, 'Mealie CMS : 1 demande en attente');
  assert.equal(mail([], null).subject, 'Mealie CMS : 6 demandes en attente');
});

test('compose lists at most 20 requests then summarises', () => {
  const { text, html } = mail(Array.from({ length: 25 }, (_, i) => request(i + 1)));
  assert.equal(text.split('\n').filter(line => line.startsWith('- [')).length, 20);
  assert.ok(text.includes('… et 5 autres'));
  assert.match(html, /Aliment 20/);
  assert.doesNotMatch(html, /Aliment 21/);
  assert.match(html, /… et 5 autres/);
  assert.ok(!mail([request(1)]).text.includes('… et'));
});

test('compose body wording, photo suffix and link', () => {
  const { text, html } = mail([request(1), request(2, { kind: 'photo', itemKind: 'tool', name: 'Fouet', language: 'en' })]);
  assert.ok(text.includes('6 en attente : 4 noms, 2 photos à examiner'));
  assert.ok(text.includes('- [Aliment] Aliment 1 (FR)\n'));
  assert.ok(text.includes('- [Ustensile] Fouet (EN) — photo à examiner'));
  assert.ok(!text.includes('Aliment 1 (FR) —'));
  assert.ok(text.includes('Ouvrir le CMS : https://cms.example.com/?tab=contributions'));
  assert.ok(html.includes('href="https://cms.example.com/?tab=contributions"'));
  assert.match(html, /Fouet/);
  assert.match(html, /Photo à examiner/);
  assert.match(html, /Ustensile/);
  assert.doesNotMatch(text + html, /Vous recevez ce message|Réglages|Notifications par e-mail/);
});

test('notification markup escapes names and languages and accepts only a configured web origin', () => {
  const raw = request(1, { name: '<img src=x> & "Sel"', language: 'en<svg>' });
  const { html } = mail([raw], 'https://cms.example.org:8443/');
  assert.match(html, /&lt;img src=x&gt; &amp; &quot;Sel&quot;/);
  assert.match(html, /EN&lt;SVG&gt;/);
  assert.doesNotMatch(html, /<img|<svg/i);
  assert.ok(html.includes('href="https://cms.example.org:8443/?tab=contributions"'));
  for (const origin of [null, '', 'not a URL', 'javascript:alert(1)', 'https://a:b@cms.example.org', 'https://cms.example.org/?key=x']) {
    const result = mail([raw], origin);
    assert.doesNotMatch(result.text + result.html, /Ouvrir le CMS|href=/);
  }
});

test('a daily reminder with no new requests shows the backlog and link only', () => {
  const { html, text } = mail([], 'https://cms.example.org', { names: 0, photos: 1 });
  assert.match(html, /1 demande en attente/);
  assert.match(html, /1 photo/);
  assert.match(html, /Ouvrir le CMS/);
  assert.doesNotMatch(html + text, /nouvelle demande/i);
});

test('the sender name is optional and cannot break the quoted From header', () => {
  const full = { ...defaultNotificationSettings, recipient: 'a@example.com', fromAddress: 'b@example.com', smtpHost: 'smtp.example.com' };
  assert.equal(notificationSettingsSchema.safeParse({ ...full, fromName: '' }).success, true);
  for (const bad of ['Mealie "CMS"', 'Mealie \\ CMS', '"', '\\']) {
    assert.equal(notificationSettingsSchema.safeParse({ ...full, fromName: bad }).success, false, `fromName ${JSON.stringify(bad)}`);
  }
  assert.equal(notificationSettingsSchema.safeParse({ ...full, fromName: 'L’atelier de Mealie' }).success, true);
  assert.deepEqual(mailSender({ ...full, fromName: '' }), { email: 'b@example.com' });
  assert.deepEqual(mailSender(full), { name: 'Mealie CMS', email: 'b@example.com' });
});
