import test from 'node:test';
import assert from 'node:assert/strict';
import { sessionTokenNeedsRefresh } from '../src/lib/sessionTokenExpiry';

const HOUR = 3600;
interface Claims { sub?: string; iat?: number; exp?: number }
const jwt = (claims: Claims) => `header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`;
const issued = 1_800_000_000;

test('a session JWT is renewed only after half of its lifetime, not on every return to the app', () => {
  const token = jwt({ sub: 'synthetic-user', iat: issued, exp: issued + 48 * HOUR });
  assert.equal(sessionTokenNeedsRefresh(token, (issued + HOUR) * 1000), false);
  assert.equal(sessionTokenNeedsRefresh(token, (issued + 23 * HOUR) * 1000), false);
  assert.equal(sessionTokenNeedsRefresh(token, (issued + 24 * HOUR) * 1000), true);
  assert.equal(sessionTokenNeedsRefresh(token, (issued + 50 * HOUR) * 1000), true, 'An expired token still tries to renew');
});

test('without an issue date a token is renewed within a day of expiry; unreadable tokens keep renewing', () => {
  const token = jwt({ exp: issued + 72 * HOUR });
  assert.equal(sessionTokenNeedsRefresh(token, issued * 1000), false);
  assert.equal(sessionTokenNeedsRefresh(token, (issued + 49 * HOUR) * 1000), true);
  assert.equal(sessionTokenNeedsRefresh('not-a-jwt', issued * 1000), true);
  assert.equal(sessionTokenNeedsRefresh('a.%%%.b', issued * 1000), true);
  assert.equal(sessionTokenNeedsRefresh(jwt({ sub: 'no expiry' }), issued * 1000), true);
});
