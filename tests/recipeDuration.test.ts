import assert from 'node:assert/strict';
import Module from 'node:module';
import test from 'node:test';

const path = require.resolve('../src/i18n');
const stub = new Module(path);
stub.loaded = true;
stub.exports = { t: (key: string, values: object) => JSON.stringify([key, values]) };
require.cache[path] = stub;
const { parseMinutes, formatTimeText, matchesTimeFilters }: typeof import('../src/lib/timeEstimate') = require('../src/lib/timeEstimate');

test('ISO recipe durations include whole days in time filters and labels', () => {
  assert.equal(parseMinutes('P1DT1M'), 1441);
  assert.equal(parseMinutes('P2D'), 2880);
  assert.equal(parseMinutes('PT1H30M'), 90);
  assert.equal(parseMinutes('PT30S'), 1);
  assert.equal(parseMinutes('PT'), null);
  assert.equal(parseMinutes('P1DT'), null);
  assert.equal(formatTimeText('P1DT1M'), formatTimeText('PT24H1M'));
  assert.equal(matchesTimeFilters({ totalTime: 'P1DT1M' }, { maxTotalMinutes: 120 }), false);
});
