import test from 'node:test';
import assert from 'node:assert/strict';
import { formatQuantity } from '../src/lib/quantityFormat';
import { convertToMetric, scaleFreeformIngredientText } from '../src/lib/unitConversion';

test('common kitchen fractions display as fractions, not decimals', () => {
  assert.equal(formatQuantity(0.25), '¼');
  assert.equal(formatQuantity(1.5), '1 ½');
  assert.equal(formatQuantity(0.333333), '⅓');
  assert.equal(formatQuantity(2.6667), '2 ⅔');
  assert.equal(formatQuantity(0.125), '⅛');
  assert.equal(formatQuantity(3), '3');
});

test('values that are not a clean fraction stay decimal', () => {
  assert.equal(formatQuantity(0.4), '0.4');
  assert.equal(formatQuantity(1.37), '1.37');
});

test('metric amounts never use fractions', () => {
  assert.equal(formatQuantity(2.5, { fractions: false }), '2.5');
});

test('spoons stay spoons in metric mode', () => {
  assert.equal(convertToMetric(1, { name: 'tablespoon', abbreviation: 'tbsp' }), null);
  assert.equal(convertToMetric(0.5, { name: 'teaspoon' }), null);
});

test('cups of a known dry food convert to grams, unknown foods to ml', () => {
  assert.deepEqual(convertToMetric(1, { name: 'cup' }, 'all-purpose flour'), { quantity: 125, unitLabel: 'g' });
  assert.deepEqual(convertToMetric(0.5, { name: 'cup' }, 'Sugar'), { quantity: 100, unitLabel: 'g' });
  assert.deepEqual(convertToMetric(1, { name: 'cup' }, 'milk'), { quantity: 237, unitLabel: 'ml' });
  assert.deepEqual(convertToMetric(1, { name: 'cup' }, 'flour tortillas'), { quantity: 237, unitLabel: 'ml' });
});

test('mass units still convert to grams', () => {
  assert.deepEqual(convertToMetric(1, { name: 'lb' }), { quantity: 454, unitLabel: 'g' });
});

test('freeform text keeps fractions and converts cups of flour to grams', () => {
  assert.equal(scaleFreeformIngredientText('1/2 cup sugar', 1, false), '½ cup sugar');
  assert.equal(scaleFreeformIngredientText('1 1/2 cups flour', 1, true), '188 g flour');
  assert.equal(scaleFreeformIngredientText('2 tbsp butter', 1, true), '2 tbsp butter');
});
