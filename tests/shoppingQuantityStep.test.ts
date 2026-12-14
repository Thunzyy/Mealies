import test from 'node:test';
import assert from 'node:assert/strict';
import { stepShoppingQuantity } from '../src/lib/shoppingPresentation';

test('+ and − step the typed quantity by one, keeping the decimal comma', () => {
  assert.equal(stepShoppingQuantity('', 1), '1', 'No quantity yet: + starts at one');
  assert.equal(stepShoppingQuantity('2', 1), '3');
  assert.equal(stepShoppingQuantity('2,5', 1), '3,5');
  assert.equal(stepShoppingQuantity('2.5', -1), '1.5');
  assert.equal(stepShoppingQuantity('0,1', 1), '1,1');
});

test('− down to nothing clears the quantity instead of going to zero', () => {
  assert.equal(stepShoppingQuantity('1', -1), '');
  assert.equal(stepShoppingQuantity('0,5', -1), '');
  assert.equal(stepShoppingQuantity('', -1), '');
});

test('text that is not a quantity restarts from one with +, and is left alone by −', () => {
  assert.equal(stepShoppingQuantity('abc', 1), '1');
  assert.equal(stepShoppingQuantity('abc', -1), 'abc');
});
