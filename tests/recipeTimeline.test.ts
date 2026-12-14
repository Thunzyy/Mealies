import test from 'node:test';
import assert from 'node:assert/strict';
import { pageSchema, timelineEventSchema } from '../src/lib/mealieSchemas';

test('timeline accepts Mealie events but rejects incomplete event dates', () => {
  const item = { id: 'event', recipeId: 'recipe', subject: 'Made for lunch', eventType: 'info', timestamp: '2026-10-19T12:00:00Z', eventMessage: null };
  const page = { page: 1, per_page: 20, total: 1, total_pages: 1, items: [item] };
  assert.equal(pageSchema(timelineEventSchema).parse(page).items[0].subject, item.subject);
  assert.equal(timelineEventSchema.safeParse({ ...item, timestamp: undefined }).success, false);
  assert.equal(timelineEventSchema.safeParse({ ...item, recipeId: undefined }).success, false);
});
