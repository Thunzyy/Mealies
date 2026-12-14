import test from 'node:test';
import assert from 'node:assert/strict';
import { hasUnpublishedChanges, publicationEntries } from '../src/publication-state';
import type { CatalogueEntry } from '../../shared/catalogue-contract/contract';

const make = (id: string, label: string, status: CatalogueEntry['status'] = 'ready'): CatalogueEntry => ({
  id: `item-${id}`, kind: 'tool', status, image: { hash: 'a'.repeat(64), provenance: 'ai', source: 'fixture', license: 'test' },
  translations: { en: { label, aliases: [] } },
});

test('same ready entries in any order and key order are published', () => {
  const published = [make('a', 'A'), make('b', 'B')];
  const reordered = { translations: { en: { aliases: [], label: 'B' } }, image: published[1].image, status: 'ready', kind: 'tool', id: 'item-b' } satisfies CatalogueEntry;
  assert.equal(hasUnpublishedChanges([reordered, make('a', 'A'), make('c', 'C', 'draft')], published), false);
});

test('an edited ready entry is unpublished', () => {
  assert.equal(hasUnpublishedChanges([make('a', 'A2')], [make('a', 'A')]), true);
});

test('an added ready entry is unpublished', () => {
  assert.equal(hasUnpublishedChanges([make('a', 'A'), make('b', 'B')], [make('a', 'A')]), true);
});

test('archiving a published entry is unpublished', () => {
  assert.equal(hasUnpublishedChanges([make('a', 'A', 'archived')], [make('a', 'A')]), true);
});

test('without a snapshot, only ready entries count', () => {
  assert.equal(hasUnpublishedChanges([], null), false);
  assert.equal(hasUnpublishedChanges([make('a', 'A', 'draft')], null), false);
  assert.equal(hasUnpublishedChanges([make('a', 'A')], null), true);
  assert.equal(hasUnpublishedChanges([], []), false);
});

test('an entry back in draft keeps its published version', () => {
  const published = [make('a', 'A')];
  assert.equal(hasUnpublishedChanges([make('a', 'A2', 'draft')], published), false);
  assert.deepEqual(publicationEntries([make('a', 'A2', 'draft'), make('b', 'B', 'draft')], published), published);
  assert.deepEqual(publicationEntries([], published), [], 'a deleted entry leaves the catalogue');
});
