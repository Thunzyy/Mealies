import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import type * as Multipart from '../src/lib/nativeMultipart';

class FakeRNFormData {
  _parts: Array<[string, string | Multipart.NativeFilePart | Multipart.NativeFile | Blob]> = [];
  append(name: string, value: string | Multipart.NativeFilePart) { this._parts.push([name, value]); }
}
interface SerializerContext { FormData: typeof FakeRNFormData; Blob: typeof Blob; Uint8Array: typeof Uint8Array; TextEncoder: typeof TextEncoder }

// Execute the installed Expo serializer, not a duplicated approximation. Native
// file access is replaced with synthetic bytes; no HTTP request is performed.
function moduleAt<T>(relative: string, context: SerializerContext): T {
  const source = readFileSync(path.join(process.cwd(), relative), 'utf8');
  const compiled = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
  const exports = {};
  vm.runInNewContext(compiled, {...context, exports, require: () => ({blobToArrayBufferAsync: async () => { throw new Error('Unexpected Blob conversion'); }})});
  // SAFETY: T describes the named module executed above; these integration
  // tests invoke its real exports and assert the installed serializer result.
  return exports as T;
}

test('native recipe uploads serialize with Expo 57, preserving file name, MIME and scalar fields', async () => {
  const context = {FormData: FakeRNFormData, Blob, Uint8Array, TextEncoder};
  const {installFormDataPatch} = moduleAt<{installFormDataPatch: (form: typeof FakeRNFormData) => void}>('node_modules/expo/src/winter/FormData.ts', context);
  installFormDataPatch(FakeRNFormData);
  const {NativeMultipart, normalizeNativeMultipart} = moduleAt<typeof Multipart>('src/lib/nativeMultipart.ts', context);
  const {convertFormDataAsync} = moduleAt<{convertFormDataAsync: (form: FormData | FakeRNFormData, boundary: string) => Promise<{body: Uint8Array}>}>('node_modules/expo/src/winter/fetch/convertFormData.ts', context);
  const legacy = new FakeRNFormData();
  legacy.append('image', {uri: 'file:///synthetic.jpg', name: 'recipe-photo.jpg', type: 'image/jpeg'});
  legacy.append('extension', 'jpg');
  await assert.rejects(convertFormDataAsync(legacy, 'test-boundary'), /Unsupported FormDataPart/);
  const form = new NativeMultipart();
  form.appendFile('image', {uri: 'file:///synthetic.jpg', name: 'recipe-photo.jpg', type: 'image/jpeg'});
  form.append('extension', 'jpg');
  form.append('empty', '');
  const converted = normalizeNativeMultipart(form, () => ({name: 'device-hash.jpg', type: 'application/octet-stream', bytes: async () => new TextEncoder().encode('SYNTHETIC IMAGE BYTES')}));
  const result = await convertFormDataAsync(converted, 'test-boundary');
  const body = new TextDecoder().decode(result.body);
  assert.match(body, /name="image"; filename="recipe-photo.jpg"/);
  assert.match(body, /content-type: image\/jpeg/);
  assert.match(body, /SYNTHETIC IMAGE BYTES/);
  assert.match(body, /name="extension"\r\n\r\njpg/);
  assert.match(body, /name="empty"\r\n\r\n\r\n/);
  assert.match(body, /--test-boundary--\r\n$/);
});
