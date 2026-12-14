import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultNotificationSettings } from '../src/notifications/settings';
import { currentFailure, passwordPlaceholder, setSecurity, toPayload } from '../web/notificationsForm';
import { createTranslator } from '../web/i18n';

const t = createTranslator('fr');

const form = { ...defaultNotificationSettings, recipient: 'a@example.com' };

test('toPayload keeps the stored password when the draft is empty', () => {
  const payload = toPayload(form, '', false);
  assert.deepEqual(payload, { settings: form });
  assert.equal('password' in payload, false);
});

test('toPayload sets a new password from the draft', () => {
  assert.deepEqual(toPayload(form, 'secret', false), { settings: form, password: 'secret' });
});

test('toPayload clears the password with null, and a draft wins over clearing', () => {
  assert.deepEqual(toPayload(form, '', true), { settings: form, password: null });
  assert.deepEqual(toPayload(form, 'new', true), { settings: form, password: 'new' });
});

test('currentFailure shows only an error newer than the last successful send', () => {
  const now = new Date('2026-12-04T12:00:00Z');
  assert.equal(currentFailure({ lastSentAt: null, lastError: null, lastErrorAt: null }, now, t), null);
  assert.equal(currentFailure({ lastSentAt: '2026-12-04T11:55:00Z', lastError: null, lastErrorAt: null }, now, t), null);
  assert.equal(currentFailure({ lastSentAt: null, lastError: 'Connexion refusée', lastErrorAt: '2026-12-04T11:59:30Z' }, now, t), 'Dernier envoi échoué (à l’instant) : Connexion refusée');
  assert.equal(currentFailure({ lastSentAt: '2026-12-01T10:00:00Z', lastError: 'Boom', lastErrorAt: '2026-12-04T11:00:00Z' }, now, t), 'Dernier envoi échoué (il y a 1 h) : Boom');
  assert.equal(currentFailure({ lastSentAt: '2026-12-04T11:30:00Z', lastError: 'Boom', lastErrorAt: '2026-12-04T11:00:00Z' }, now, t), null);
  assert.equal(currentFailure({ lastSentAt: null, lastError: 'Boom', lastErrorAt: '2026-12-02T12:00:00Z' }, now, createTranslator('en')), 'Last send failed (2 d ago): Boom');
});

test('passwordPlaceholder masks a stored password', () => {
  assert.equal(passwordPlaceholder(true, false, t), '••••••••••••••••');
  assert.equal(passwordPlaceholder(true, true, t), 'Sera effacé à l’enregistrement');
  assert.equal(passwordPlaceholder(false, false, t), '');
});

test('setSecurity moves the port only while it is still the other default', () => {
  assert.deepEqual(setSecurity({ ...form, smtpPort: 587, smtpSecurity: 'starttls' }, 'tls'), { ...form, smtpPort: 465, smtpSecurity: 'tls' });
  assert.deepEqual(setSecurity({ ...form, smtpPort: 465, smtpSecurity: 'tls' }, 'starttls'), { ...form, smtpPort: 587, smtpSecurity: 'starttls' });
  assert.equal(setSecurity({ ...form, smtpPort: 2525 }, 'tls').smtpPort, 2525);
});
