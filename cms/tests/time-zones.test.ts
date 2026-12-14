import test from 'node:test';
import assert from 'node:assert/strict';
import { timeZoneGroups } from '../web/timeZones';

test('time zones are grouped by region, UTC first, labelled with their offset', () => {
  const groups = timeZoneGroups('Europe/Paris', new Date('2026-01-15T12:00:00Z'));
  assert.equal(groups[0].region, 'UTC');
  const europe = groups.find(group => group.region === 'Europe');
  assert.deepEqual(europe?.zones.find(zone => zone.value === 'Europe/Paris'), { value: 'Europe/Paris', label: 'Paris · GMT+1' });
  const america = groups.find(group => group.region === 'America');
  assert.ok(america?.zones.some(zone => zone.value === 'America/New_York' && zone.label === 'New York · GMT-5'));
  const values = groups.flatMap(group => group.zones.map(zone => zone.value));
  assert.equal(new Set(values).size, values.length, 'no duplicate');
});

test('a saved zone the browser does not list is kept selectable', () => {
  const values = timeZoneGroups('Etc/GMT+3').flatMap(group => group.zones.map(zone => zone.value));
  assert.ok(values.includes('Etc/GMT+3'));
});
