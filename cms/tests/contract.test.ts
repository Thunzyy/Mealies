import test from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { catalogueConflicts, contributionSchema, entrySchema, resolveCatalogueEntry, type CatalogueEntry } from '../../shared/catalogue-contract/contract';
import { cleanCataloguePng } from '../src/images';
import { validateUploadedPng } from '../src/upload';

const flour = (): CatalogueEntry => ({ id: 'wheat-flour', kind: 'food', status: 'ready', image: null, translations: {
  fr: { label: 'Farine', aliases: ['farine de blé'] }, en: { label: 'Flour', aliases: ['plain flour'] }, de: { label: 'Mehl', aliases: ['Weizenmehl'] },
} });
test('all languages resolve to one identity without rewriting quantities or guessing composites', () => {
  const entry = flour();
  for (const name of ['farine', ' flour ', 'MEHL', 'plain flour']) assert.equal(resolveCatalogueEntry([entry], 'food', name)?.id, entry.id);
  assert.equal(resolveCatalogueEntry([entry], 'food', 'almond flour'), undefined);
  assert.equal(resolveCatalogueEntry([entry], 'food', '100g flour'), undefined);
  assert.equal(resolveCatalogueEntry([entry], 'tool', 'flour'), undefined);
  assert.equal(resolveCatalogueEntry([{ ...entry, status: 'draft' }], 'food', 'flour'), undefined);
});
test('ambiguous aliases in different languages are blocked and never resolve arbitrarily', () => {
  const entries = [flour(), { ...flour(), id: 'other-flour' }];
  assert.ok(catalogueConflicts(entries).length > 0);
  assert.equal(resolveCatalogueEntry(entries, 'food', 'Mehl'), undefined);
  const variants:CatalogueEntry[]=['Spätzle–Presse','SPATZLE PRESSE'].map((name,index)=>({...flour(),id:'tool-'+index,kind:'tool',translations:{de:{label:name,aliases:[]}}}));
  assert.equal(catalogueConflicts(variants,'publish').length,1);
  assert.deepEqual(catalogueConflicts(variants),[]);
  assert.equal(resolveCatalogueEntry(variants,'tool','Spätzle Presse'),undefined);
  assert.deepEqual(catalogueConflicts(variants.map(entry=>({...entry,kind:'food'})),'publish'),[]);
});
test('contracts reject extra private contribution fields and require explicit consent', () => {
  assert.equal(contributionSchema.safeParse({ name: 'Farine', language: 'fr', consent: false }).success, false);
  assert.equal(contributionSchema.safeParse({ name: 'Farine', language: 'fr', consent: true, serverUrl: 'private' }).success, false);
  assert.equal(contributionSchema.safeParse({ name: 'Farine', language: 'fr', consent: true }).success, true);
  assert.equal(entrySchema.safeParse({ ...flour(), id: '../media' }).success, false);
});
test('PNG processing validates dimensions and signature, retains alpha, strips trailing metadata', () => {
  const source = new PNG({ width: 32, height: 32 });
  source.data.fill(0); source.data[0] = 255; source.data[3] = 127;
  const original = PNG.sync.write(source, { colorType: 6 });
  const clean = cleanCataloguePng(original);
  assert.throws(() => cleanCataloguePng(Buffer.concat([original, Buffer.from('private metadata')])));
  assert.equal(clean.includes(Buffer.from('private metadata')), false);
  assert.equal(PNG.sync.read(clean).data[3], 127);
  assert.throws(() => cleanCataloguePng(Buffer.from('<svg/>')));
  const malicious = Buffer.from(original); malicious.writeUInt32BE(20000, 16);
  assert.throws(() => cleanCataloguePng(malicious));
});

test('Worker native PNG validation preserves RGBA and rejects corrupt or trailing data', async () => {
  const source = new PNG({ width: 32, height: 32 });
  source.data.fill(0); source.data[0] = 255; source.data[3] = 127;
  const prepared = cleanCataloguePng(PNG.sync.write(source));
  const clean = await validateUploadedPng(prepared);
  assert.equal(PNG.sync.read(Buffer.from(clean)).data[3], 127);
  const corrupt = Buffer.from(prepared); corrupt[corrupt.length - 16] ^= 1;
  await assert.rejects(validateUploadedPng(corrupt));
  await assert.rejects(validateUploadedPng(Buffer.concat([prepared, Buffer.from('private')])));
});
