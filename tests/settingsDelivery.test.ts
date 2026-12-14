import assert from 'node:assert/strict';
import test from 'node:test';
import { editDelivery, eventGroups, notifierPayload, notifierSchema, toLocalTime, toUtcTime, webhookPayload, webhookSchema } from '../src/lib/settings/delivery';

const common = { id: 'test-id', groupId: 'group', householdId: 'household', name: 'Original', enabled: true };
const webhook = webhookSchema.parse({ ...common, url: 'https://example.invalid/webhook', webhookType: 'mealplan', scheduledTime: '23:45:58.345' });
const notifier = notifierSchema.parse({ ...common, appriseUrl: 'redacted', options: {
  id: 'option-id', recipeUpdated: false, mealplanEntryCreated: false, webhookTask: true, dataExport: true,
} });

test('webhooks preserve the server time when editing another field, including concurrent changes', () => {
  const draft = editDelivery(webhook, -330);
  assert.equal(draft.time, '05:15');
  assert.equal(toUtcTime(draft.time, -330), '23:45');
  assert.equal(toLocalTime('01:15', 210), '21:45');
  const latest = { ...webhook, url: 'https://example.invalid/changed', scheduledTime: '20:15:45', enabled: false };
  const payload = webhookPayload({ ...draft, name: ' Updated ' }, webhook, latest, -330);
  assert.deepEqual(payload, { webhookType: 'mealplan', name: 'Updated', url: latest.url, enabled: false, scheduledTime: latest.scheduledTime });
  assert.equal(webhookPayload({ ...draft, time: '00:30' }, webhook, latest, -330).scheduledTime, '19:00');
  assert.throws(() => toUtcTime('24:00'));
  assert.equal(webhookSchema.safeParse({ ...webhook, scheduledTime: 'invalid' }).success, false);
});

test('editing a notifier keeps its private destination and changes only the events the user changed', () => {
  const draft = editDelivery(notifier);
  assert.equal(draft.destination, '');
  assert.equal(Object.hasOwn(notifier, 'appriseUrl'), false);
  draft.options.recipeUpdated = true;
  const latest = { ...notifier, name: 'Changed', options: { ...notifier.options, mealplanEntryCreated: true, futureEvent: true } };
  const updated = notifierPayload(draft, notifier, latest);
  assert.deepEqual(updated.options, { recipeUpdated: true, mealplanEntryCreated: true, webhookTask: true, dataExport: true, futureEvent: true });
  assert.equal(updated.appriseUrl, null);
  assert.equal(updated.name, 'Changed');
  assert.equal(notifierPayload({ ...draft, destination: ' mailto://example.invalid ' }, notifier, latest).appriseUrl, 'mailto://example.invalid');
});

test('all notification types offered by Mealie appear once across eight event sections', () => {
  assert.equal(eventGroups.length, 8);
  const keys = eventGroups.flatMap(([, values]) => [...values]);
  assert.equal(keys.length, 22);
  assert.equal(new Set(keys).size, 22);
});
