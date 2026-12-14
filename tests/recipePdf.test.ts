import test from 'node:test';
import assert from 'node:assert/strict';
import { formatIngredientPreview } from '../src/lib/ingredientFormatting';
import { recipePdfIngredients } from '../src/lib/recipePdf';

test('PDF ingredients render structured values without server display/originalText', () => {
  const result = recipePdfIngredients([
    { quantity: 1.5, unit: { name: 'grammes', abbreviation: 'g' }, food: { name: 'sel' }, note: 'fin' },
    { quantity: 0, food: { name: 'poivre' }, note: 'au goût' },
    { note: 'Un peu d’huile' },
  ]);
  assert.equal(result, '<li>1.5 g sel (fin)</li><li>poivre (au goût)</li><li>Un peu d’huile</li>');
  assert.equal(result.includes('<li></li>'), false);
});

test('PDF preserves custom display, freeform text and section headings while escaping HTML', () => {
  const result = recipePdfIngredients([
    { title: 'Sauce <rapide>', quantity: 2, food: { name: 'œufs' }, display: '2 œufs ou 3 blancs & jaunes' },
    { originalText: '<script>alert("test")</script>', disableAmount: true },
  ]);
  assert.match(result, /<strong>Sauce &lt;rapide&gt;<\/strong>/);
  assert.match(result, /2 œufs ou 3 blancs &amp; jaunes/);
  assert.equal(result.includes('<script>'), false);
  assert.match(result, /&lt;script&gt;/);
});

test('shared ingredient preview handles empty display and amounts disabled by Mealie', () => {
  assert.equal(formatIngredientPreview({ quantity: 0, food: { name: 'sel' } }), 'sel');
  assert.equal(formatIngredientPreview({ display: '', originalText: 'Une poignée de noix', disableAmount: true }), 'Une poignée de noix');
  assert.equal(formatIngredientPreview({ quantity: 2, unit: { name: 'cuillères', abbreviation: '' }, food: { name: 'huile' } }), '2 cuillères huile');
  assert.equal(formatIngredientPreview({ quantity: 1, originalText: '1 boîte de tomates non analysée' }), '1 boîte de tomates non analysée');
});
