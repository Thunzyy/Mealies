import test from 'node:test';
import assert from 'node:assert/strict';
import { ingredientPresentation } from '../src/lib/ingredientPresentation';

test('structured ingredients keep the converted and scaled amount from the displayed line', () => {
  assert.deepEqual(ingredientPresentation({
    quantity: 1, unit: { name: 'lb' }, food: { name: 'pommes de terre' }, note: 'épluchées',
  }, '907 g pommes de terre (épluchées)'), {
    name: 'pommes de terre', amount: '907 g', note: 'épluchées',
  });
});

test('unparsed ingredients retain their complete text rather than guessing a food or quantity', () => {
  const line = '1 boîte de tomates, environ 400 g';
  assert.deepEqual(ingredientPresentation({ quantity: 0, note: line }, line), { name: line });
  assert.deepEqual(ingredientPresentation({ quantity: 1, note: 'au goût' }, '1 pincée de sel'), { name: '1 pincée de sel' });
});

test('custom display text and zero-quantity structured foods are never partially discarded', () => {
  const ingredient = { quantity: 2, food: { name: 'œufs' }, note: 'battus' };
  assert.deepEqual(ingredientPresentation(ingredient, '2 œufs entiers ou 3 blancs'), { name: '2 œufs entiers ou 3 blancs' });
  assert.deepEqual(ingredientPresentation({ quantity: 0, food: { name: 'sel' } }, 'sel, au goût'), { name: 'sel, au goût' });
  assert.deepEqual(ingredientPresentation(undefined, 'huile d’olive'), { name: 'huile d’olive' });
});

test('food names that also occur earlier in the amount split only at the exact final suffix', () => {
  assert.deepEqual(ingredientPresentation({ quantity: 3, food: { name: 'g' } }, '3 g g'), { name: 'g', amount: '3 g' });
});
