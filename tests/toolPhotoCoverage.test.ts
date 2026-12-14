import test from 'node:test';
import assert from 'node:assert/strict';
import { toolPhotoCoverage } from '../src/lib/catalogue/toolPhotoCoverage';
import { resolveCatalogueEntry, type CatalogueEntry } from '../shared/catalogue-contract/contract';

const entry: CatalogueEntry = {
  id: 'test-press', kind: 'tool', status: 'ready',
  translations: {fr:{label:'Presse de test',aliases:[]},de:{label:'Testpresse',aliases:['Testgerät']}},
  image: {hash:'a'.repeat(64),provenance:'photo',source:'fixture',license:'test'},
};

test('a bundled illustration or a published utensil alias in any language suppresses the photo prompt', () => {
  assert.equal(toolPhotoCoverage('Couteau', [], 'unavailable'), 'illustrated');
  assert.equal(toolPhotoCoverage('  TESTGERÄT  ', [entry], 'ready'), 'illustrated');
  assert.equal(toolPhotoCoverage('TESTGERAT', [entry], 'ready'), 'illustrated');
  assert.equal(toolPhotoCoverage('Testgerät', [{...entry,kind:'food'}], 'ready'), 'missing');
  assert.equal(toolPhotoCoverage('Testgerät', [{...entry,status:'draft'}], 'ready'), 'missing');
});

test('tool variants match a whole alias from a unique entry and retain the stored spelling', () => {
  const press = { ...entry, translations: { fr: { label: 'Presse à purée', aliases: ['Presse-légumes'] } } };
  for (const name of ['PRESSE   A PUREE', ' presse–le\u0301gumes ', 'Presse legumes']) {
    assert.equal(resolveCatalogueEntry([press], 'tool', name), press);
  }
  const other = { ...press, id: 'other-press', translations: { en: { label: 'Presse legumes', aliases: [] } } };
  assert.equal(resolveCatalogueEntry([press, other], 'tool', 'presse légumes'), undefined);
  assert.equal(resolveCatalogueEntry([press], 'tool', 'Presse à purée électrique'), undefined);
  assert.equal(resolveCatalogueEntry([{ ...press, kind: 'food' }], 'food', 'Presse legumes'), undefined);
});

test('the uploader needs a name and a known catalogue edition before treating an illustration as missing', () => {
  assert.equal(toolPhotoCoverage(' ', [], 'ready'), 'unnamed');
  assert.equal(toolPhotoCoverage('Presse de test', [], 'loading'), 'loading');
  assert.equal(toolPhotoCoverage('Presse de test', [], 'unavailable'), 'unavailable');
  assert.equal(toolPhotoCoverage('Presse de test', [], 'ready'), 'missing');
});
