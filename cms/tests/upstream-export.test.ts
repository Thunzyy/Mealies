import test from 'node:test';
import assert from 'node:assert/strict';
import { importableManifest, importRateKey } from '../src/upstream-export';
import type { CatalogueEntry, CatalogueManifest } from '../../shared/catalogue-contract/contract';

const H1 = 'a'.repeat(64);
const H2 = 'b'.repeat(64);
const make = (id: string, hash: string | null, provenance: 'ai' | 'photo'): CatalogueEntry => ({
  id, kind: 'tool', status: 'ready',
  image: hash ? { hash, provenance, source: 'fixture', license: 'test' } : null,
  translations: { en: { label: id, aliases: [] } },
});
const ai = (id: string, hash: string) => make(id, hash, 'ai');
const photo = (id: string, hash: string) => make(id, hash, 'photo');
const manifest = (entries: CatalogueEntry[]): CatalogueManifest => ({ schemaVersion: 1, revision: 7, publishedAt: '2026-12-04T00:00:00.000Z', entries });

test('importable manifest drops adopted user photos only', () => {
  const result = importableManifest(manifest([ai('whisk', H1), photo('ladle', H2)]), new Set([H2]));
  assert.deepEqual(result.entries.map(e => e.id), ['whisk']);
  assert.equal(result.revision, manifest([]).revision);
});

test('importable manifest keeps entries without an image', () => {
  const result = importableManifest(manifest([make('bare', null, 'ai')]), new Set([H2]));
  assert.deepEqual(result.entries.map(e => e.id), ['bare']);
});

test('import rate key prefers the calling Worker zone, then the client address', () => {
  assert.equal(importRateKey(new Headers({ 'CF-Worker': 'cms.example.org', 'CF-Connecting-IP': '203.0.113.7' })), 'cms.example.org');
  assert.equal(importRateKey(new Headers({ 'CF-Connecting-IP': '203.0.113.7' })), '203.0.113.7');
  assert.equal(importRateKey(new Headers()), 'local');
});
