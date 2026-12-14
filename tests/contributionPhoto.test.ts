import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { crc32 } from 'node:zlib';
import * as zod from 'zod';
import * as contract from '../shared/catalogue-contract/contract';
import * as originModule from '../shared/catalogue-contract/origin';
import type * as Client from '../src/lib/catalogue/client';
import type * as Photo from '../src/lib/catalogue/contributionPhoto';
import type * as Multipart from '../src/lib/nativeMultipart';

class NativeForm {
  _parts: Array<[string, string | Multipart.NativeFile]> = [];
  append(key: string, value: string | Multipart.NativeFile) { this._parts.push([key, value]); }
}
function moduleAt<T>(file: string, dependencies: ReadonlyMap<string, unknown> = new Map()): T {
  const compiled = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: false },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports, FormData: NativeForm, Blob, Uint8Array, DataView, TextEncoder, URL, Error,
    require: (key: string) => { assert.ok(dependencies.has(key), 'Unexpected dependency ' + key); return dependencies.get(key); } });
  // SAFETY: the named application and Expo modules populate their named exports here.
  return exports as T;
}

const original = readFileSync('assets/catalogue/bowl.png');
const text = Buffer.from('Comment\0PRIVATE metadata');
const comment = Buffer.alloc(12 + text.length);
comment.writeUInt32BE(text.length); comment.write('tEXt', 4); text.copy(comment, 8);
comment.writeUInt32BE(crc32(comment.subarray(4, -4)), comment.length - 4);
const privateImage = Buffer.concat([original.subarray(0, 33), comment, original.subarray(33)]);
const source = 'file:///private/household-image.jpg', temporary = 'file:///cache/generated.png';
const origin = 'https://library.example', input = { name: ' Fouet ', language: 'fr', photoUri: source };

const { installFormDataPatch } = moduleAt<{ installFormDataPatch: (value: typeof NativeForm) => void }>('node_modules/expo/src/winter/FormData.ts');
installFormDataPatch(NativeForm);
const { convertFormDataAsync } = moduleAt<{ convertFormDataAsync: (value: NativeForm, boundary: string) => Promise<{ body: Uint8Array<ArrayBuffer> }> }>(
  'node_modules/expo/src/winter/fetch/convertFormData.ts', new Map([['../../utils/blobUtils', {}]]));

function fixture(status = 202, receipt = {}, onSaved?: () => void) {
  const removed: string[] = [], released: string[] = [];
  let converted: Buffer | undefined, renders = 0;
  const sizes: Array<{ width: number; height: number }> = [];
  class File {
    exists = true;
    size = privateImage.length;
    constructor(readonly uri: string) {}
    async bytes() { assert.equal(this.uri, temporary); return privateImage; }
    delete() { removed.push(this.uri); }
  }
  const manipulator = { manipulate(uri: string) {
    assert.equal(uri, source);
    return {
      release() { released.push('context'); }, resize(size: { width: number; height: number }) { sizes.push(size); },
      async renderAsync() {
        const first = renders++ === 0;
        return { width: 1200, height: 1600, release() { released.push(first ? 'original' : 'thumbnail'); },
          async saveAsync(options: { format: string }) { assert.equal(options.format, 'png'); onSaved?.(); return { uri: temporary }; } };
      },
    };
  } };
  const photoModule = moduleAt<typeof Photo>('src/lib/catalogue/contributionPhoto.ts', new Map(Object.entries({
    'expo-image-manipulator': { ImageManipulator: manipulator, SaveFormat: { PNG: 'png' } },
    'expo-file-system': { File }, '../nativeMultipart': moduleAt<typeof Multipart>('src/lib/nativeMultipart.ts'),
    './localToolPhoto': { MAX_TOOL_PHOTO_BYTES: 10 * 1024 * 1024 },
    'expo/fetch': { fetch: async (url: string, init: RequestInit) => {
      assert.equal(url, origin + '/api/contributions/photo');
      assert.equal(init.method, 'POST'); assert.equal(init.credentials, 'omit'); assert.equal(init.redirect, 'error');
      assert.equal(init.headers, undefined); assert.ok(init.signal);
      const boundary = 'expo-integration';
      assert.ok(init.body instanceof NativeForm);
      const { body } = await convertFormDataAsync(init.body, boundary);
      converted = Buffer.from(body);
      return Response.json(receipt, { status });
    } },
  })));
  const client = moduleAt<typeof Client>('src/lib/catalogue/client.ts', new Map(Object.entries({
    zod, '../../../shared/catalogue-contract/contract': contract, '../../../shared/catalogue-contract/origin': originModule, './contributionPhoto': photoModule,
  })));
  return { client, photoModule, sizes, removed, released, body: () => converted };
}

test('an explicit photo proposal uses Expo multipart, contains pixels only and cleans the generated preview', async () => {
  const f = fixture(202, { accepted: true });
  await f.client.contributeToolPhoto(origin, input, new AbortController().signal);
  const fields = Object.entries({kind:'tool',name:'Fouet',language:'fr',consent:'true'})
    .map(([key,value]) => '--expo-integration\r\ncontent-disposition: form-data; name="' + key + '"\r\n\r\n' + value + '\r\n').join('');
  const upload = '--expo-integration\r\ncontent-disposition: form-data; name="image"; filename="utensil.png"\r\ncontent-type: image/png\r\n\r\n';
  assert.deepEqual(f.body(), Buffer.concat([Buffer.from(fields + upload), original, Buffer.from('\r\n--expo-integration--\r\n')]));
  assert.equal(f.sizes[0].width, 384); assert.equal(f.sizes[0].height, 512);
  assert.deepEqual(f.removed, [temporary]); assert.deepEqual(f.released, ['thumbnail','original','context']);
});

test('photo cancellation and unsuitable images do not reach the CMS', async () => {
  const ac = new AbortController(); const f = fixture(202, { accepted: true }, () => ac.abort());
  await assert.rejects(f.client.contributeToolPhoto(origin, input, ac.signal), /aborted/);
  assert.deepEqual(f.removed, [temporary]); assert.equal(f.body(), undefined);
  assert.throws(() => f.photoModule.contributionDimensions(16, 5000), /invalid-photo/);
  assert.throws(() => f.photoModule.contributionPixels(privateImage.subarray(0, -4)), /invalid-photo/);
  assert.equal(f.photoModule.contributionDimensions(300, 150).width, 300);
  await assert.rejects(f.client.contributeToolPhoto(origin, { ...input, photoUri: 'https://example.org/private.jpg' }, new AbortController().signal), /invalid-photo/);
});

test('the app distinguishes the CMS conflict reason, limits and unacknowledged proposals', async () => {
  for (const [status, receipt, error] of [
    [409,{code:'already_illustrated'},'already-illustrated'], [409,{code:'photo_pending'},'photo-pending'],
    [409,{code:'upload_in_progress'},'upload-in-progress'], [409,{code:'request_closed'},'request-closed'],
    [429,{},'rate-limit'], [503,{},'contribution-unavailable'], [202,{accepted:false},'contribution-unavailable'],
  ] as const) {
    const f = fixture(status, receipt);
    await assert.rejects(f.client.contributeToolPhoto(origin, input, new AbortController().signal), new RegExp(error));
    assert.deepEqual(f.removed, [temporary]);
  }
});
