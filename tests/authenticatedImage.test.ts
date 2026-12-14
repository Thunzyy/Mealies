import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import type { ImageURISource } from 'react-native';

const uri = 'https://mealie.example.test/api/media/recipes/example/images/original.webp';
const dataUri = 'data:image/webp;base64,c3ludGhldGlj';
interface Effect { dependencies: unknown[]; cleanup?: () => void }
interface HookExports { useAuthenticatedImage?: (url: string | undefined, token: string) => ImageURISource | undefined }
function harness(proxy: Record<string, string> = {}, browser = false, fail = false) {
  const slots: unknown[] = [];
  const effects: Array<() => void> = [];
  const requests: Array<{ url: string; token: string }> = [];
  let cursor = 0;
  let dirty = false;
  const exports: HookExports = {};
  const dependencies = new Map(Object.entries({
    react: {
      useState: <T,>(initial: T) => {
        const index = cursor++;
        if (!(index in slots)) slots[index] = initial;
        return [slots[index], (value: T) => { slots[index] = value; dirty = true; }];
      },
      useEffect: (effect: () => (() => void) | void, next: unknown[]) => {
        const index = cursor++;
        // SAFETY: hook order is stable; this slot is written only by useEffect.
        const previous = slots[index] as Effect | undefined;
        if (previous && next.every((value, i) => Object.is(value, previous.dependencies[i]))) return;
        const current: Effect = { dependencies: next };
        slots[index] = current;
        effects.push(() => { previous?.cleanup?.(); current.cleanup = effect() || undefined; });
      },
    },
    '../lib/proxySessionHeaders': { peekProxyHeaderRecord: () => undefined, getProxyHeaderRecord: async () => proxy },
    '../lib/browserTransport': {
      usesBrowserTransport: () => browser,
      authenticatedAsset: async (url: string, token: string) => {
        requests.push({ url, token });
        if (fail) throw new Error('Média inaccessible (403).');
        return dataUri;
      },
    },
  }));
  const js = ts.transpileModule(readFileSync('src/hooks/useAuthenticatedImage.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(js, { exports, require: (name: string) => {
    assert.ok(dependencies.has(name), `Unexpected dependency ${name}`);
    return dependencies.get(name);
  } });
  return {
    requests,
    async settle(url: string | null = uri, token = 'synthetic-token') {
      let result: ImageURISource | undefined;
      let passes = 0;
      do {
        assert.ok(passes++ < 12, 'Image hook must settle');
        cursor = 0; dirty = false;
        assert.ok(exports.useAuthenticatedImage);
        result = exports.useAuthenticatedImage(url ?? undefined, token);
        while (effects.length) effects.shift()!();
        await new Promise<void>(resolve => setImmediate(resolve));
      } while (dirty);
      return result ? structuredClone(result) : undefined;
    },
  };
}

test('native proxy images use authenticated media transport and expose only image data to the loader', async () => {
  const h = harness({ 'CF-Access-Client-Id': 'synthetic-client', 'CF-Access-Client-Secret': 'synthetic-secret' });
  assert.deepEqual(await h.settle(), { uri: dataUri });
  assert.deepEqual(h.requests, [{ url: uri, token: 'synthetic-token' }]);
  await h.settle();
  assert.equal(h.requests.length, 1, 'Repeated renders reuse the bounded image cache');
  await h.settle(uri, 'another-synthetic-token');
  assert.equal(h.requests.length, 2, 'Another account cannot reuse the previous token cache entry');
});

test('direct native images retain bearer headers and browser images retain their authenticated transport', async () => {
  const direct = harness();
  assert.deepEqual(await direct.settle(), { uri, headers: { Authorization: 'Bearer synthetic-token' } });
  assert.equal(direct.requests.length, 0);
  const browser = harness({}, true);
  assert.deepEqual(await browser.settle(), { uri: dataUri });
  assert.equal(browser.requests.length, 1);
});

test('denied or absent images keep the placeholder without an unauthenticated fallback', async () => {
  const h = harness({ 'CF-Access-Client-Id': 'synthetic-client' }, false, true);
  assert.equal(await h.settle(), undefined);
  assert.equal(h.requests.length, 1);
  assert.equal(await h.settle(null), undefined);
  assert.equal(h.requests.length, 1);
});
