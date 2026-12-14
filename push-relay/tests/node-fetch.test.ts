import test from 'node:test';
import assert from 'node:assert/strict';
import { createNodeMealieFetch, isPublicAddress } from '../src/node-fetch.ts';
import { fetchMealie } from '../src/instance.ts';

test('public address check', () => {
  for (const address of ['10.1.2.3', '192.168.42.2', '127.0.0.1', '100.64.0.1', '::1', 'fd12::1', 'fe80::1', '169.254.169.254'])
    assert.equal(isPublicAddress(address), false, address);
  for (const address of ['1.1.1.1', '2606:4700::1111']) assert.equal(isPublicAddress(address), true, address);
});

test('the Node relay never reads a host that resolves to a private address', async () => {
  const fetcher = createNodeMealieFetch(async () => [{ address: '192.168.42.2', family: 4 }]);
  await assert.rejects(fetcher('https://mealie.example.com/api/app/about'), /outside the public network/);
  await assert.rejects(createNodeMealieFetch()('https://10.0.0.1/api/app/about'), /not public/);
});

test('Node and Workers only use HTTPS for Mealie reads', async () => {
  for (const read of [createNodeMealieFetch(), fetchMealie]) {
    await assert.rejects(read('http://mealie.invalid/api/app/about'), /require HTTPS/);
  }
});
