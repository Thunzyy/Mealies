import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { PNG } from 'pngjs';
import { entrySchema, manifestSchema } from '../../shared/catalogue-contract/contract';

// This integration suite talks only to the local Wrangler emulator, never production.
test('D1/R2 flow: auth, upload, concurrency, publication, translations, rollback and consent', { skip: process.env.CATALOGUE_INTEGRATION !== '1' }, async () => {
  const secrets = Object.fromEntries(readFileSync('.dev.vars', 'utf8').trim().split(/\r?\n/).map(line => line.split('=')));
  const admin = secrets.ADMIN_TOKEN; const automation = secrets.AUTOMATION_TOKEN;
  const origin = 'http://127.0.0.1:8787';
  const call = (path: string, method: string = 'GET', payload?: string | Buffer, token = admin) => fetch(origin + path, {
    method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': payload instanceof Uint8Array ? 'image/png' : 'application/json' }, body: payload instanceof Uint8Array ? new Uint8Array(payload) : payload,
  });
  assert.equal((await call('/api/admin/entries', 'GET', undefined, 'invalid')).status, 401);
  assert.equal((await call('/api/admin/usage', 'GET', undefined, '')).status, 401);
  assert.equal((await call('/api/admin/usage', 'GET', undefined, automation)).status, 403);
  assert.equal((await call('/api/admin/relay', 'GET', undefined, automation)).status, 403);
  const relay = await call('/api/admin/relay');
  assert.equal(relay.headers.get('cache-control'), 'no-store');
  z.object({connected:z.boolean(),lastSeen:z.string().nullable()}).strict().parse(await relay.json());
  const usage = await call('/api/admin/usage');
  assert.equal(usage.status, 200); assert.equal(usage.headers.get('cache-control'), 'no-store');
  assert.equal(z.object({ limits: z.object({ storageBytes: z.number() }) }).parse(await usage.json()).limits.storageBytes, 5_000_000_000);
  assert.equal((await call('/api/admin/publish', 'POST', '{}', automation)).status, 403);
  const stamp = crypto.randomUUID().slice(0, 8);
  const png = new PNG({ width: 32, height: 32 }); png.data.fill(0); png.data.set(crypto.getRandomValues(new Uint8Array(16))); png.data[3] = 255;
  const upload = await call('/api/admin/images', 'POST', PNG.sync.write(png)); assert.equal(upload.status, 201, await upload.clone().text());
  const { hash } = z.object({ hash: z.string() }).parse(await upload.json());
  assert.equal((await call(`/media/${hash}.png`, 'GET', undefined, '')).status, 401, 'unpublished files must be private');
  assert.equal((await call('/api/admin/images', 'POST', Buffer.from('<svg>bad</svg>'))).status, 400);
  const entry = entrySchema.parse({ id: `test-${stamp}`, kind: 'food', status: 'ready', image: { hash, provenance: 'ai', source: 'local synthetic fixture', license: 'test' }, translations: {
    fr: { label: `Farine ${stamp}`, aliases: [] }, en: { label: `Flour ${stamp}`, aliases: [] }, de: { label: `Mehl ${stamp}`, aliases: [] },
  } });
  const save = (revision: number, value = entry, token = admin) => call(`/api/admin/entries/${value.id}`, 'PUT', JSON.stringify({ expectedRevision: revision, entry: value }), token);
  assert.equal((await save(0)).status, 200);
  assert.equal((await save(0)).status, 409, 'stale draft cannot overwrite');
  assert.equal((await save(1, entry, automation)).status, 403, 'automation cannot replace reviewed content');
  const listingSchema = z.object({ state: z.object({ draft_revision: z.number(), publication_revision: z.number(), unpublished: z.boolean() }), entries: z.array(z.object({ revision: z.number(), entry: entrySchema })) });
  const listing = () => call('/api/admin/entries').then(result => result.json()).then(value => listingSchema.parse(value));
  const publish = async () => { const { state } = await listing(); return call('/api/admin/publish', 'POST', JSON.stringify({ draftRevision: state.draft_revision, publicationRevision: state.publication_revision })); };
  assert.equal((await listing()).state.unpublished, false, 'saving a ready entry publishes it');
  const history = z.object({ snapshots: z.array(z.object({ id: z.string(), revision: z.number() })) }).parse(await (await call('/api/admin/history')).json());
  const snapshot = history.snapshots[0];
  const publicResult = await call('/api/catalogue', 'GET', undefined, '');
  const first = manifestSchema.parse(await publicResult.json());
  assert.equal(first.entries.find(item => item.id === entry.id)?.translations.de.label, `Mehl ${stamp}`);
  assert.equal((await call(`/media/${hash}.png`, 'GET', undefined, '')).status, 200);
  assert.equal((await fetch(origin + '/api/catalogue', { headers: { 'If-None-Match': publicResult.headers.get('ETag')! } })).status, 304);
  const weakTag = 'W/' + publicResult.headers.get('ETag')!.replace(/^W\//, '');
  assert.equal((await fetch(origin + '/api/catalogue', { headers: { 'If-None-Match': weakTag } })).status, 304);
  assert.equal((await fetch(origin + '/api/catalogue', { headers: { 'If-None-Match': 'W/"catalogue-stale"' } })).status, 200);
  const importTagged = { 'X-Mealie-Import': '1' };
  const importable = await fetch(origin + '/api/catalogue?importable=1', { headers: importTagged });
  assert.equal(importable.status, 200); assert.equal(importable.headers.get('cache-control'), 'no-store'); assert.equal(importable.headers.get('etag'), null);
  manifestSchema.parse(await importable.json());
  const importStatuses: number[] = [];
  for (let index = 0; index < 11; index++) importStatuses.push((await fetch(`${origin}/media/${hash}.png`, { headers: importTagged })).status);
  assert.ok(importStatuses.includes(429), `imported media must be throttled: ${importStatuses.join(',')}`);
  assert.equal((await fetch(origin + '/api/catalogue?importable=1', { headers: importTagged })).status, 200, 'the importable manifest is not throttled');
  for (let index = 0; index < 11; index++) assert.notEqual((await fetch(`${origin}/media/${hash}.png`)).status, 429, 'plain app requests are not throttled');
  const collision = { ...entry, id: `collision-${stamp}` };
  assert.equal((await save(0, collision)).status, 409, 'a colliding alias is refused before it is written');
  const automatic = { ...entry, id: `automatic-${stamp}` };
  assert.equal((await save(0, automatic, automation)).status, 200);
  assert.equal((await listing()).entries.find(item => item.entry.id === automatic.id)?.entry.status, 'draft');
  const prior = (await listing()).state;
  assert.equal((await call(`/api/admin/entries/${entry.id}?revision=1`, 'DELETE')).status, 200);
  assert.equal((await call('/api/admin/publish', 'POST', JSON.stringify({ draftRevision: prior.draft_revision, publicationRevision: prior.publication_revision }))).status, 409);
  assert.equal((await publish()).status, 200);
  assert.equal(manifestSchema.parse(await (await call('/api/catalogue')).json()).entries.some(item => item.id === entry.id), false);
  const current = (await listing()).state;
  assert.equal((await call('/api/admin/restore', 'POST', JSON.stringify({ id: snapshot.id, draftRevision: current.draft_revision, publicationRevision: current.publication_revision }))).status, 200);
  assert.equal(manifestSchema.parse(await (await call('/api/catalogue')).json()).entries.some(item => item.id === entry.id), true);
  assert.equal((await call('/api/contributions', 'POST', JSON.stringify({ name: 'Sarrasin', language: 'fr', consent: false }), '')).status, 400);
  assert.equal((await call('/api/contributions', 'POST', JSON.stringify({ name: `Sarrasin ${stamp}`, language: 'fr', consent: true }), '')).status, 202);
  const requests = z.object({items:z.array(z.object({ name: z.string() }))}).parse(await (await call('/api/admin/contributions')).json()).items;
  assert.ok(requests.some(item => item.name === `Sarrasin ${stamp}`));
  // Leave no ready synthetic entry in the next public snapshot.
  assert.equal((await publish()).status, 200);
});
