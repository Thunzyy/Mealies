import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HouseholdMemberError, HouseholdMemberSubmission, householdMemberInputSchema, validateHouseholdMemberInput,
  type HouseholdMemberInput,
} from '../src/lib/householdMembers';

const input: HouseholdMemberInput = {
  fullName: ' Synthetic Parent ', username: ' parent ', email: ' parent@example.invalid ', password: 'initial-test-password',
};

test('member input normalizes account fields while preserving the exact password', () => {
  const parsed = validateHouseholdMemberInput({ ...input, password: ' pass word ' });
  assert.ok(parsed.success);
  assert.deepEqual(parsed.data, {
    fullName: 'Synthetic Parent', username: 'parent', email: 'parent@example.invalid', password: ' pass word ',
  });
});

test('display name, username, valid email and eight-character password are required', () => {
  for (const invalid of [
    { fullName: ' ' }, { username: ' ' }, { email: 'invalid-address' }, { email: '' },
    { password: '1234567' }, { password: '' }, { password: '        ' },
  ]) assert.equal(validateHouseholdMemberInput({ ...input, ...invalid }).success, false);
  assert.equal(validateHouseholdMemberInput({ ...input, password: '12345678' }).success, true);
});

test('creation boundary rejects extra role, household and permission fields', () => {
  for (const additional of [{ admin: true }, { household: 'another-household' }, { canInvite: true }, { canManage: true }]) {
    assert.equal(householdMemberInputSchema.safeParse({ ...input, ...additional }).success, false);
  }
});

test('submission lock dispatches once despite repeated synchronous calls', async () => {
  const submission = new HouseholdMemberSubmission();
  let resolveCreate: (value: string) => void = () => {};
  let writes = 0;
  const created = new Promise<string>(resolve => { resolveCreate = resolve; });
  const create = async () => { writes++; return created; };
  const scope = { isCurrent: () => true };
  assert.equal(submission.busy, false);
  const first = submission.run(scope, create);
  assert.equal(submission.busy, true);
  assert.deepEqual(await submission.run(scope, create), { status: 'busy' });
  assert.equal(writes, 1);
  resolveCreate('synthetic-member');
  assert.deepEqual(await first, { status: 'saved', value: 'synthetic-member' });
  assert.equal(submission.busy, false);
});

test('stale account, focus or unmounted scope dispatches nothing', async () => {
  const submission = new HouseholdMemberSubmission();
  let writes = 0;
  const result = await submission.run({ isCurrent: () => false }, async () => { writes++; return 'created'; });
  assert.deepEqual(result, { status: 'stale' });
  assert.equal(writes, 0);
  assert.equal(submission.busy, false);
});

test('an account change during creation suppresses the old success and releases the lock', async () => {
  const submission = new HouseholdMemberSubmission();
  let current = true;
  const result = await submission.run({ isCurrent: () => current }, async () => {
    current = false;
    return 'old-account-member';
  });
  assert.deepEqual(result, { status: 'stale' });
  assert.equal(submission.busy, false);
});

test('a stale failure cannot show credentials or an old account error', async () => {
  const submission = new HouseholdMemberSubmission();
  let current = true;
  assert.deepEqual(await submission.run({ isCurrent: () => current }, async () => {
    current = false;
    throw new Error('synthetic server response containing credentials');
  }), { status: 'stale' });
  assert.equal(submission.busy, false);
});

test('current failure surfaces only the fixed boundary error and permits explicit retry', async () => {
  const submission = new HouseholdMemberSubmission();
  await assert.rejects(submission.run({ isCurrent: () => true }, async () => {
    throw new HouseholdMemberError('duplicate');
  }), error => {
    assert.ok(error instanceof HouseholdMemberError);
    assert.equal(error.code, 'duplicate');
    assert.equal(error.message, 'This account already exists.');
    return true;
  });
  assert.equal(submission.busy, false);
  assert.deepEqual(await submission.run({ isCurrent: () => true }, async () => 'retry'), { status: 'saved', value: 'retry' });
});
