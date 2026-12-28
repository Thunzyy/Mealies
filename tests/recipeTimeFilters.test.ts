import assert from 'node:assert/strict';
import Module from 'node:module';
import test from 'node:test';

const path = require.resolve('../src/i18n');
const stub = new Module(path);
stub.loaded = true;
stub.exports = {};
require.cache[path] = stub;
const { matchesTimeFilters }: typeof import('../src/lib/timeEstimate') = require('../src/lib/timeEstimate');

test('only active time filters read recipe durations', () => {
  const recipe = {
    get prepTime(): string { throw new Error('unexpected prep read'); },
    get performTime(): string { throw new Error('unexpected cook read'); },
    totalTime: '30 min',
  };
  assert.equal(matchesTimeFilters(recipe, {}), true);
  assert.equal(matchesTimeFilters(recipe, { maxTotalMinutes: 30 }), true);
  assert.equal(matchesTimeFilters(recipe, { maxTotalMinutes: 29 }), false);
  assert.equal(matchesTimeFilters({}, { maxCookMinutes: 30 }), false);
  assert.equal(matchesTimeFilters({ prepTime: '10', cookTime: '20' }, { maxTotalMinutes: 29 }), false);
});
