import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthSessionCoordinator } from '../src/lib/authSessionCoordinator';

test('a late refresh cannot leave account A credentials after account B signs in', async () => {
  const sessions = new AuthSessionCoordinator();
  let stored = 'account A';
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const refresh = sessions.write(sessions.current(), async () => { await gate; stored = 'refreshed A'; });
  await Promise.resolve(); // The old native secure-store write is already in flight.
  const accountB = sessions.begin();
  const signIn = sessions.write(accountB, async () => { stored = 'account B'; });
  release();
  assert.equal(await refresh, false, 'Old completion must not update React auth state');
  assert.equal(await signIn, true);
  assert.equal(stored, 'account B');
});

test('logout clears storage after an already-started refresh and drops queued stale refreshes', async () => {
  const sessions = new AuthSessionCoordinator();
  const old = sessions.current();
  let stored: string | null = 'account A';
  let staleRan = false;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const started = sessions.write(old, async () => { await gate; stored = 'refreshed A'; });
  await Promise.resolve();
  const stale = sessions.write(old, async () => { staleRan = true; });
  const logout = sessions.write(sessions.begin(), async () => { stored = null; });
  release();
  await Promise.all([started, stale, logout]);
  assert.equal(stored, null);
  assert.equal(staleRan, false);
});

test('a storage failure does not prevent a later session from committing', async () => {
  const sessions = new AuthSessionCoordinator();
  await assert.rejects(sessions.write(sessions.current(), async () => { throw new Error('synthetic storage failure'); }));
  let stored = false;
  assert.equal(await sessions.write(sessions.begin(), async () => { stored = true; }), true);
  assert.equal(stored, true);
});
