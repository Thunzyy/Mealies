import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeBrowserServer } from '../src/lib/browserTransportCore';
import { pushServerUrl } from '../src/lib/push/contract';

// Issue #114: self-hosted Mealie servers are often plain HTTP on the local
// network. Android must not block them at the OS level, matching iOS.
test('Android release builds allow HTTP to self-hosted Mealie servers', () => {
  type PluginEntry = string | [string, { android?: { usesCleartextTraffic?: boolean } }];
  const { expo }: { expo: { plugins: PluginEntry[] } } = JSON.parse(readFileSync('app.json', 'utf8'));
  const buildProperties = expo.plugins.find((entry: PluginEntry) => Array.isArray(entry) && entry[0] === 'expo-build-properties');
  assert.ok(Array.isArray(buildProperties), 'expo-build-properties plugin is configured');
  assert.equal(buildProperties[1].android?.usesCleartextTraffic, true);
});

// The Expo SDK 58 bare template ships NSAllowsArbitraryLoads=false with
// NSAllowsLocalNetworking=true, and iOS ignores NSAllowsArbitraryLoads when
// NSAllowsLocalNetworking is present. Prebuild merges top-level Info.plist
// keys shallowly, so the app's own dictionary must replace the template's.
test('iOS release builds allow HTTP to any self-hosted Mealie server', () => {
  type Ats = { NSAllowsArbitraryLoads?: boolean; NSAllowsLocalNetworking?: boolean };
  const { expo }: { expo: { ios: { infoPlist: { NSAppTransportSecurity?: Ats } } } } = JSON.parse(readFileSync('app.json', 'utf8'));
  const template = { NSAppTransportSecurity: { NSAllowsArbitraryLoads: false, NSAllowsLocalNetworking: true } };
  const merged = { ...template, ...expo.ios.infoPlist };
  assert.deepEqual(merged.NSAppTransportSecurity, { NSAllowsArbitraryLoads: true });
});

test('browser sign-in and the push relay stay HTTPS only', () => {
  assert.equal(normalizeBrowserServer('http://192.168.1.20:9000'), 'https://192.168.1.20:9000');
  assert.equal(pushServerUrl('http://push.example.com', true), undefined);
});
