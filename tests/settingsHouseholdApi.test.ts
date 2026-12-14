import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { z, type JSONType } from 'zod';
import * as models from '../src/lib/settings/householdModels';
import * as memberProfile from '../src/lib/memberProfile';
import type * as Account from '../src/lib/settings/memberAccount';
import type * as Household from '../src/lib/settings/householdAdmin';
import type { ShoppingRequestScope } from '../src/lib/mealieApi';

const actor = { id: 'actor', username: 'user', group: 'Test', groupSlug: 'group', household: 'Test', groupId: 'group',
  householdId: 'home', canManage: true, canManageHousehold: true, admin: false };
const scope: ShoppingRequestScope = { serverUrl: 'https://synthetic.example', token: 'fixture', isCurrent: () => true };
const code = ts.transpileModule(readFileSync('src/lib/settings/householdAdmin.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function householdService(replies: object[], fresh = actor) {
  const calls: { path: string; method: string; body?: JSONType }[] = [];
  const client = {
    settingsRead: async (schema: z.ZodType, path: string) => { calls.push({ path, method: 'GET' }); return schema.parse(replies.shift()); },
    settingsWrite: async (schema: z.ZodType, path: string, method: string, body: JSONType) => {
      calls.push({ path, method, body }); return schema.parse(replies.shift());
    },
    settingsDelete: async (path: string) => { calls.push({ path, method: 'DELETE' }); },
  };
  const dependencies = new Map<string, object>(Object.entries({
    zod: { z }, '../mealieApi': { api: {
      getSelf: async () => fresh,
      adminGetUser: async (id: string) => {
        calls.push({ path: '/api/admin/users/' + id, method: 'GET' });
        return replies.shift();
      },
      adminUpdateUser: async (body: { id: string }) => {
        calls.push({ path: '/api/admin/users/' + body.id, method: 'PUT', body });
        return replies.shift();
      },
    } }, './householdModels': models, './client': client,
  }));
  // SAFETY: load the actual service while supplying synthetic API replies at its HTTP boundary.
  const api = {} as typeof Household;
  vm.runInNewContext(code, { exports: api, require: (key: string) => dependencies.get(key) });
  return { api, calls };
}

test('saving preferences uses the correct scope and merges only edited fields into the current server record', async () => {
  const group = models.groupPreferences.parse({ id: 'pref', groupId: 'group', privateGroup: false, showAnnouncements: true });
  const changed = { ...group, privateGroup: true };
  const latest = { ...group, showAnnouncements: false };
  const service = householdService([latest, { ...latest, privateGroup: true }]);
  await service.api.saveGroupPreferences(group, changed, actor, scope);
  assert.deepEqual(JSON.parse(JSON.stringify(service.calls)), [
    { path: '/api/groups/preferences', method: 'GET' },
    { path: '/api/groups/preferences', method: 'PUT', body: { privateGroup: true, showAnnouncements: false } },
  ]);
  for (const stale of [{ ...actor, canManage: false }, { ...actor, householdId: 'other' }]) {
    const denied = householdService([], stale);
    await assert.rejects(denied.api.saveGroupPreferences(group, changed, actor, scope));
    assert.equal(denied.calls.length, 0);
  }
});

test('household members and rules are readable without management rights, foreign records are excluded', async () => {
  const rule = models.mealRule.parse({ id: 'rule', groupId: actor.groupId, householdId: actor.householdId, day: 'sunday', entryType: 'lunch', queryFilterString: 'last_made <= $NOW-3d' });
  const member = models.householdMember.parse({ ...actor, fullName: null, username: null, canInvite: false, canOrganize: false });
  const reader = { ...actor, canManage: false, canManageHousehold: false };
  const service = householdService([{ items: [member, { ...member, householdId: 'elsewhere' }] }, { items: [rule, { ...rule, groupId: 'elsewhere' }] }], reader);
  assert.deepEqual((await service.api.loadMembers(reader, scope)).map(m => m.id), [member.id]);
  assert.deepEqual((await service.api.loadMealRules(reader, scope)).map(r => r.id), [rule.id]);
  assert.deepEqual(service.calls.map(c => c.method), ['GET', 'GET']);
});

test('creating, editing and removing meal rules use distinct scoped endpoints and reject concurrent server edits', async () => {
  const input: models.RuleInput = { day: 'sunday', entryType: 'lunch', queryFilterString: 'last_made <= $NOW-3d' };
  const rule = models.mealRule.parse({ id: 'rule', groupId: actor.groupId, householdId: actor.householdId, ...input });
  const next = { ...rule, queryFilterString: 'last_made >= $NOW-3d' };
  const reader = { ...actor, canManage: false, canManageHousehold: false };
  const service = householdService([rule, rule, next, next], reader);
  await service.api.saveMealRule(reader, null, input, scope);
  await service.api.saveMealRule(reader, rule, { ...input, queryFilterString: next.queryFilterString }, scope);
  await service.api.removeMealRule(reader, next, scope);
  assert.deepEqual(service.calls.map(c => [c.method, c.path]), [
    ['POST', '/api/households/mealplans/rules'], ['GET', '/api/households/mealplans/rules/rule'], ['PUT', '/api/households/mealplans/rules/rule'],
    ['GET', '/api/households/mealplans/rules/rule'], ['DELETE', '/api/households/mealplans/rules/rule'],
  ]);
  const stale = householdService([next], reader);
  await assert.rejects(stale.api.removeMealRule(reader, rule, scope));
  assert.deepEqual(stale.calls.map(c => c.method), ['GET']);
});

test('an administrator deletes another household account only after re-reading rights and membership', async () => {
  const admin = { ...actor, admin: true };
  const member = models.householdMember.parse({ ...actor, id: 'kid', fullName: 'Kid', username: 'kid', admin: false, canInvite: false, canOrganize: false });
  const self = models.householdMember.parse({ ...actor, fullName: null, username: null, admin: true, canInvite: false, canOrganize: false });
  const service = householdService([{ items: [self, member] }], admin);
  await service.api.deleteMember(member, admin, scope);
  assert.deepEqual(service.calls, [
    { path: '/api/households/members?perPage=-1', method: 'GET' },
    { path: '/api/admin/users/kid', method: 'DELETE' },
  ]);
  // Never their own account, never without fresh admin rights, never someone who left the household.
  const ownAccount = householdService([{ items: [self] }], admin);
  await assert.rejects(ownAccount.api.deleteMember(self, admin, scope));
  const demoted = householdService([{ items: [member] }], { ...admin, admin: false });
  await assert.rejects(demoted.api.deleteMember(member, admin, scope));
  const moved = householdService([{ items: [{ ...member, householdId: 'elsewhere' }] }], admin);
  await assert.rejects(moved.api.deleteMember(member, admin, scope));
  for (const denied of [ownAccount, demoted, moved]) assert.equal(denied.calls.some(call => call.method === 'DELETE'), false);
});

test('a server admin without group management can edit member permissions without replacing unrelated changes', async () => {
  const admin = { ...actor, admin: true, canManage: false };
  const opened = models.householdMember.parse({ ...actor, id: 'target', fullName: 'Original', canInvite: false, canOrganize: false });
  const account = { ...opened, email: 'person@example.test', fullName: 'Updated', cacheKey: null, canOrganize: true };
  const service = householdService([account, { ...account, canInvite: true }], admin);
  const updated = await service.api.savePermissions(opened, { ...opened, canInvite: true }, admin, scope);
  assert.equal(updated.canInvite, true);
  assert.equal(updated.canOrganize, true);
  assert.deepEqual(service.calls.map(c => c.method), ['GET', 'PUT']);
  assert.deepEqual(structuredClone(service.calls[1].body), { ...account, canInvite: true });
  for (const invalid of [{ ...account, householdId: 'other' }, { ...account, admin: true }, { ...account, id: admin.id }]) {
    const blocked = householdService([invalid], admin);
    await assert.rejects(blocked.api.savePermissions(opened, { ...opened, canInvite: true }, admin, scope));
    assert.equal(blocked.calls.length, 1);
  }
  const demoted = householdService([account], { ...admin, admin: false });
  await assert.rejects(demoted.api.savePermissions(opened, { ...opened, canInvite: true }, admin, scope));
  assert.equal(demoted.calls.length, 0);
  const ignored = householdService([account, account], admin);
  await assert.rejects(ignored.api.savePermissions(opened, { ...opened, canInvite: true }, admin, scope));
});

test('Edit account saves switches alone or with a rename in one PUT and preserves unrelated changes', async () => {
  const admin = { ...actor, admin: true, canManage: false };
  const form = { fullName: 'Member', username: 'member', email: 'member@example.test', password: '' };
  const original = models.householdMember.parse({ ...actor, id: 'target', fullName: form.fullName, canInvite: false, canOrganize: false });
  const edits = { original, draft: { ...original, canInvite: true } };
  const fresh = { ...original, email: form.email, canOrganize: true, custom: 'preserve' };
  const writes: (typeof fresh)[] = [];
  let target = fresh;
  const api = {
    getSelf: async () => admin,
    adminGetUser: async () => target,
    adminUpdateUser: async (value: typeof fresh) => { writes.push(value); return value; },
  };
  // SAFETY: the transpiled memberAccount module populates this exports object before use.
  const service = {} as typeof Account;
  const dependencies = new Map<string, object>(Object.entries({
    '../mealieApi': { api }, '../memberProfile': memberProfile, './householdModels': models,
  }));
  const source = ts.transpileModule(readFileSync('src/lib/settings/memberAccount.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(source, { exports: service, require: (key: string) => dependencies.get(key) });
  for (const fullName of [form.fullName, 'Renamed']) {
    await service.saveMemberAccount(original.id, form, { ...form, fullName }, admin, scope, edits);
    assert.deepEqual(structuredClone(writes.pop()), { ...fresh, fullName, canInvite: true });
    assert.equal(writes.length, 0);
  }
  target = { ...fresh, admin: true };
  await assert.rejects(service.saveMemberAccount(original.id, form, form, admin, scope, edits));
  assert.equal(writes.length, 0);
});
