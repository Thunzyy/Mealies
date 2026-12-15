import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { z } from 'zod';
import type { ShoppingRequestScope } from '../src/lib/mealieApi';
import { defaultEventFlags } from '../src/lib/push/contract';

interface DeferredResume { current?: () => void }
type RunEnrollment = (action: () => Promise<void>) => Promise<void>;

const filename = 'src/context/PushContext.tsx';
const file = ts.createSourceFile(filename, readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const session = file.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'usePushSession');
assert(session && ts.isFunctionDeclaration(session) && session.body);
const statements = session.body.statements;

function callback(name: string) {
  const declaration = statements.find(node => ts.isVariableStatement(node)
    && node.declarationList.declarations.some(item => item.name.getText() === name));
  assert(declaration);
  return declaration.getText();
}

test('grouped preferences publish one snapshot, including on legacy relays and partial failures', async () => {
  const change = statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'change');
  assert(change);
  const code = ts.transpileModule([callback('run'), change.getText(), 'change;'].join('\n'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  class RelayError extends Error {
    constructor(readonly status: number) { super(); }
  }
  const kinds = ['recipeUpdated', 'mealCreated'];
  for (const mode of ['batch', 'legacy', 'partial', 'forbidden']) {
    const calls: string[] = [];
    const snapshots: string[][] = [];
    const saves: string[][] = [];
    const applied: string[] = [];
    let notice: string | undefined;
    // SAFETY: the program above returns the extracted change function with a valid group preference.
    const execute = vm.runInNewContext(code, {
      useCallback: <T>(fn: T) => fn, account: 'account', choices: 'choices', MealieHttpError: RelayError,
      scope: { isCurrent: () => true }, writing: {}, active: { current: true }, deferredResume: {}, revision: { current: 0 },
      setBusy() {}, setLoading() {}, isIosPushSigningError: () => false,
      setNotice: (value: string) => { notice = value; }, currentPushKey: async () => 'key',
      updatePush: async (_scope: ShoppingRequestScope, _key: string, patch: { kind?: string; kinds?: string[] }) => {
        calls.push(patch.kind ?? 'batch');
        if (mode === 'forbidden') throw new RelayError(403);
        if (patch.kinds && mode !== 'batch') throw new RelayError(400);
        if (mode === 'partial' && patch.kind === kinds[1]) throw new RelayError(503);
        applied.push(...(patch.kinds ?? [String(patch.kind)]));
        return { installation: { enabled: true, events: Object.fromEntries(applied.map(kind => [kind, true])) } };
      },
      setStatus: (value: { installation: { events: object } }) => snapshots.push(Object.keys(value.installation.events)),
      savePushDevicePreference: async (_key: string, value: { events: object }) => saves.push(Object.keys(value.events)),
    }) as (patch: { kinds: string[]; enabled: boolean }) => Promise<void>;
    await execute({ kinds, enabled: true });
    assert.deepEqual(calls, mode === 'batch' || mode === 'forbidden' ? ['batch'] : ['batch', ...kinds]);
    assert.deepEqual(snapshots, mode === 'forbidden' ? [] : [mode === 'partial' ? kinds.slice(0, 1) : kinds]);
    assert.deepEqual(saves, snapshots);
    assert.equal(notice, mode === 'partial' || mode === 'forbidden' ? 'saveFailed' : undefined);
  }
});

test('foreground events received during enrollment refresh once after the write completes', async () => {
  const resumeEffect = statements.find(node => ts.isExpressionStatement(node)
    && node.getText().includes('const resume = () =>'));
  assert(resumeEffect);

  const code = ts.transpileModule(callback('run') + '\n' + resumeEffect.getText() + '\nrun;', {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const writing = { current: false };
  const deferredResume: DeferredResume = {};
  let foreground: ((state: string) => void) | undefined;
  let reads = 0;
  // SAFETY: the evaluated code ends with the actual run callback extracted above.
  const run = vm.runInNewContext(code, {
    useCallback: <T>(callback: T) => callback,
    useEffect: (effect: () => void) => effect(),
    account: 'test-account',
    nativeBuild: true,
    managedPush: undefined,
    Platform: { OS: 'android' },
    scope: { token: 'test-token', isCurrent: () => true },
    active: { current: true },
    writing,
    deferredResume,
    revision: { current: 0 },
    setBusy: () => {},
    setLoading: () => {},
    setNotice: () => {},
    revokeOtherPushKeys: async () => {},
    refresh: () => { reads++; },
    AppState: {
      addEventListener(_event: string, listener: (state: string) => void) {
        foreground = listener;
        return { remove() {} };
      },
    },
  }) as RunEnrollment;
  assert(foreground);
  assert.equal(reads, 1);
  let finish = () => {};
  const gate = new Promise<void>(resolve => { finish = resolve; });
  const operation = run(() => gate);
  assert.equal(writing.current, true);
  foreground('active');
  foreground('active');
  assert.equal(reads, 1);
  finish();
  await operation;
  assert.equal(reads, 2);
  assert.equal(deferredResume.current, undefined);
});

const enrollmentCode = ts.transpileModule([
  ...file.statements.flatMap(node => ts.isFunctionDeclaration(node)
    && node.getEnd() < session.getStart()
    && !node.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword) ? [node.getText()] : []),
  callback('run'), callback('activate'), callback('refresh'), '({ activate, refresh });',
].join('\n'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

function iosEnrollment(options: {
  releaseType?: 'DEVELOPMENT' | 'APP_STORE'; apns?: 'development'; granted?: boolean;
  paused?: boolean; deny?: boolean; tokenError?: Error; missingProject?: boolean;
} = {}) {
  const releaseTypes = { DEVELOPMENT: 3, AD_HOC: 4, ENTERPRISE: 2, APP_STORE: 5 };
  let allowed = options.granted ?? false;
  let prompts = 0;
  let tokenRequests = 0;
  let signingRequired = false;
  let notice: string | undefined;
  const installations: { enabled: boolean; events: typeof defaultEventFlags }[] = [];
  const permission = () => ({ granted: allowed, status: allowed ? 'granted' : 'undetermined', canAskAgain: !allowed });
  const modules = {
    'expo-application': {
      ApplicationReleaseType: releaseTypes,
      getIosApplicationReleaseTypeAsync: async () => releaseTypes[options.releaseType ?? 'DEVELOPMENT'],
      getIosPushNotificationServiceEnvironmentAsync: async () => options.apns ?? null,
    },
    'expo-notifications': {
      IosAuthorizationStatus: { PROVISIONAL: 3, EPHEMERAL: 4 },
      getPermissionsAsync: async () => permission(),
      requestPermissionsAsync: async () => {
        prompts++;
        allowed = !options.deny;
        return options.deny ? { granted: false, status: 'denied', canAskAgain: false } : permission();
      },
      getExpoPushTokenAsync: async () => {
        tokenRequests++;
        if (options.tokenError) throw options.tokenError;
        return { data: 'ExpoPushToken[synthetic]' };
      },
    },
  };
  const context = {
    require: (name: keyof typeof modules) => modules[name],
    Error, z, Constants: options.missingProject ? {} : { easConfig: { projectId: 'bd7a9560-759a-4aa0-8c5e-7a36239c4bf2' } },
    useCallback: <T>(value: T) => value,
    account: 'new-household-member', choices: 'household-choices', copy: {}, locale: 'fr', nativeBuild: true, managedPush: 'https://relay.example',
    Platform: { OS: 'ios' }, AppState: { currentState: 'active' },
    scope: { token: 'session', isCurrent: () => true }, active: { current: true }, writing: { current: false },
    deferredResume: {}, discovered: { current: false }, revision: { current: 0 }, renewal: {},
    get iosSigningRequired() { return signingRequired; },
    setIosSigningRequired: (value: boolean) => { signingRequired = value; },
    setBusy: () => {}, setLoading: () => {}, setPermission: () => {}, setStatus: () => {},
    setNotice: (value: string | undefined) => { notice = value; },
    currentPushKey: async () => undefined,
    loadPushStatus: async () => ({ available: true, installation: null }),
    pushDevicePreference: async (key: string) => {
      assert.equal(key, 'household-choices', 'choices are read under the relay-independent key');
      return { paused: options.paused ?? false };
    },
    reserveAutomaticPermissionPrompt: async () => false,
    revokeOtherPushKeys: async () => {},
    savePushKey: async () => 'synthetic-key',
    enrollPush: async (_scope: ShoppingRequestScope, _key: string, _token: string, _locale: string,
      enabled: boolean, events?: typeof defaultEventFlags) => {
      const installation = { enabled, events: { ...defaultEventFlags, ...events } };
      installations.push(installation);
      return { installation };
    },
    savePushDevicePreference: async (key: string) => { assert.equal(key, 'household-choices'); },
  };
  // SAFETY: the program returns the actual activate and refresh callbacks extracted above.
  const enrollment = vm.runInNewContext(enrollmentCode, context) as {
    activate: () => Promise<void>; refresh: (interactive?: boolean) => Promise<void>;
  };
  return { ...enrollment, result: () => ({ signingRequired, notice, prompts, tokenRequests, installations }) };
}

test('iOS sideload with a profile missing APNs explains the missing capability before asking permission', async () => {
  const ios = iosEnrollment();
  await ios.refresh();
  await ios.activate();
  assert.deepEqual(ios.result(), { signingRequired: true, notice: undefined, prompts: 0, tokenRequests: 0, installations: [] });
});

test('a Store build without an embedded profile prompts and enrolls a new account by default', async () => {
  const ios = iosEnrollment({ releaseType: 'APP_STORE' });
  await ios.refresh();
  assert.deepEqual(ios.result(), {
    signingRequired: false, notice: undefined, prompts: 1, tokenRequests: 1,
    installations: [{ enabled: true, events: { recipeCreated: true, shoppingItemAdded: true, shoppingItemDeleted: true,
      shoppingListCreated: true, shoppingListDeleted: true, mealCreated: true, mealDeleted: true } }],
  });
});

test('iOS reuses granted permission, respects refusal, and honors a saved opt-out', async () => {
  const allowed = iosEnrollment({ apns: 'development', granted: true });
  const denied = iosEnrollment({ apns: 'development', deny: true });
  const paused = iosEnrollment({ apns: 'development', granted: true, paused: true });
  for (const ios of [allowed, denied, paused]) await ios.refresh();
  assert.equal(allowed.result().prompts, 0);
  assert.equal(allowed.result().installations.length, 1);
  assert.equal(denied.result().prompts, 1);
  assert.equal(denied.result().tokenRequests, 0);
  assert.equal(paused.result().prompts, 0);
  assert.equal(paused.result().tokenRequests, 0);
});

test('an APNs entitlement rejection and a transient activation failure get different states', async () => {
  const signing = iosEnrollment({ apns: 'development', granted: true,
    tokenError: new Error("no valid 'aps-environment' entitlement string found for application") });
  const offline = iosEnrollment({ apns: 'development', granted: true, tokenError: new Error('Network unavailable') });
  await signing.refresh();
  await offline.refresh();
  assert.equal(signing.result().signingRequired, true);
  assert.equal(signing.result().notice, undefined);
  assert.equal(offline.result().signingRequired, false);
  assert.equal(offline.result().notice, 'activationFailed');
});

test('a build without an Expo project does not request permission or enroll', async () => {
  const ios = iosEnrollment({ releaseType: 'APP_STORE', missingProject: true });
  await ios.refresh();
  assert.equal(ios.result().notice, undefined);
  await ios.refresh(true);
  assert.deepEqual(ios.result(), { signingRequired: false, notice: 'loadFailed', prompts: 0, tokenRequests: 0, installations: [] });
});
