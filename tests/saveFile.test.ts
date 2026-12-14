import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import type * as SaveFile from '../src/lib/saveFile';

interface WriteCall { uri: string; contents: string; encoding: string }
interface ShareCall { uri: string; mimeType: string }
interface AlertAction { text: string; onPress?: () => Promise<void>; style?: string }
interface Notice { title: string; message?: string; actions?: AlertAction[] }
interface FileTestOptions {
  platform?: string;
  permissionGranted?: boolean;
  readError?: Error;
  writeError?: Error;
  deleteError?: Error;
}

const source = ts.transpileModule(readFileSync('src/lib/saveFile.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const pdfContents = 'JVBERi0xLjcKJSVFT0Y=';
const printUri = 'file:///data/user/0/host.exp.exponent/cache/Print/example.pdf';
const cacheDirectory = 'file:///data/user/0/host.exp.exponent/cache/ExperienceData/mealie/';
const destination = 'content://documents/tree/qa/document/new-file';

function harness(options: FileTestOptions = {}) {
  const operations: string[] = [];
  const writes: WriteCall[] = [];
  const shares: ShareCall[] = [];
  const removed: string[] = [];
  const created: Array<{ directory: string; name: string; mimeType: string }> = [];
  const notices: Notice[] = [];
  const dependencies = new Map<string, object>(Object.entries({
    'react-native': { Platform: { OS: options.platform ?? 'android' } },
    './appAlert': { AppAlert: { alert: (title: string, message?: string, actions?: AlertAction[]) => { notices.push({ title, message, actions }); } } },
    '../i18n': { __esModule: true, default: { t: (key: string) => key } },
    'expo-file-system/legacy': {
      cacheDirectory, EncodingType: { Base64: 'base64' },
      StorageAccessFramework: {
        requestDirectoryPermissionsAsync: async () => {
          operations.push('permission');
          return { granted: options.permissionGranted ?? true, directoryUri: 'content://documents/tree/qa' };
        },
        createFileAsync: async (directory: string, name: string, mimeType: string) => {
          operations.push('create'); created.push({ directory, name, mimeType }); return destination;
        },
      },
      readAsStringAsync: async (uri: string, encoding: { encoding: string }) => {
        operations.push('read');
        assert.equal(uri, printUri);
        assert.equal(encoding.encoding, 'base64');
        if (options.readError) throw options.readError;
        return pdfContents;
      },
      writeAsStringAsync: async (uri: string, contents: string, encoding: { encoding: string }) => {
        operations.push('write'); writes.push({ uri, contents, encoding: encoding.encoding });
        if (options.writeError) throw options.writeError;
      },
      deleteAsync: async (uri: string) => {
        operations.push('delete'); removed.push(uri);
        if (options.deleteError) throw options.deleteError;
      },
    },
    'expo-sharing': {
      isAvailableAsync: async () => true,
      shareAsync: async (uri: string, options: { mimeType: string }) => {
        operations.push('share'); shares.push({ uri, mimeType: options.mimeType });
      },
    },
  }));
  const exports = {};
  vm.runInNewContext(source, {
    exports, Error, Date, encodeURIComponent,
    require: (id: string) => { assert.ok(dependencies.has(id), `Unexpected dependency: ${id}`); return dependencies.get(id); },
  });
  // SAFETY: the real saveFile module populated exports above; native boundaries alone are mocked.
  return { save: exports as typeof SaveFile, operations, writes, shares, removed, created, notices };
}

test('a Print PDF can be saved from its returned bytes even when Expo Go cannot read the Print URI', async () => {
  const h = harness({ readError: new Error("Location isn't readable") });
  const result = await h.save.saveFileToDevice(printUri, 'my-recipe.pdf', 'application/pdf', pdfContents);
  assert.equal(result, 'saved');
  assert.deepEqual(h.operations, ['permission', 'create', 'write']);
  assert.deepEqual(h.created, [{ directory: 'content://documents/tree/qa', name: 'my-recipe', mimeType: 'application/pdf' }]);
  assert.deepEqual(h.writes, [{ uri: destination, contents: pdfContents, encoding: 'base64' }]);
});

test('unreadable source never creates an empty SAF destination', async () => {
  const originalError = new Error("Location isn't readable");
  const h = harness({ readError: originalError });
  await assert.rejects(h.save.saveFileToDevice(printUri, 'recipe.pdf', 'application/pdf'), (error: Error) => error === originalError);
  assert.equal(h.created.length, 0);
  assert.equal(h.writes.length, 0);
});

test('ordinary source files are read before the SAF destination is created', async () => {
  const h = harness();
  assert.equal(await h.save.saveFileToDevice(printUri, 'photo.jpg', 'image/jpeg'), 'saved');
  assert.deepEqual(h.operations, ['permission', 'read', 'create', 'write']);
  assert.equal(h.created[0].mimeType, 'image/jpeg');
  assert.equal(h.created[0].name, 'photo');
});

test('cancelling folder permission reads and creates nothing', async () => {
  const h = harness({ permissionGranted: false });
  assert.equal(await h.save.saveFileToDevice(printUri, 'recipe.pdf', 'application/pdf', pdfContents), 'cancelled');
  assert.deepEqual(h.operations, ['permission']);
});

test('an empty producer result cannot create an empty document', async () => {
  const h = harness();
  await assert.rejects(h.save.saveFileToDevice(printUri, 'recipe.pdf', 'application/pdf', ''), /common.saveFailedMsg/);
  assert.equal(h.created.length, 0);
});

test('a failed SAF write removes only its newly created destination and keeps the write error', async () => {
  const originalError = new Error('Storage full');
  const h = harness({ writeError: originalError });
  await assert.rejects(h.save.saveFileToDevice(printUri, 'recipe.pdf', 'application/pdf', pdfContents), (error: Error) => error === originalError);
  assert.deepEqual(h.removed, [destination]);
});

test('failure to clean up a partial file does not hide the actual write failure', async () => {
  const originalError = new Error('Storage full');
  const h = harness({ writeError: originalError, deleteError: new Error('Provider unavailable') });
  await assert.rejects(h.save.saveFileToDevice(printUri, 'recipe.pdf', 'application/pdf', pdfContents), (error: Error) => error === originalError);
});

test('Android sharing stages supplied PDF bytes inside the scoped cache', async () => {
  const h = harness({ readError: new Error("Location isn't readable") });
  await h.save.shareFile(printUri, 'application/pdf', pdfContents);
  assert.deepEqual(h.operations, ['write', 'share']);
  assert.equal(h.writes[0].uri.startsWith(cacheDirectory), true);
  assert.equal(h.writes[0].contents, pdfContents);
  assert.deepEqual(h.shares, [{ uri: h.writes[0].uri, mimeType: 'application/pdf' }]);
  assert.equal(h.removed.length, 0, 'A receiving app may read the cache file after the share sheet resolves');
});

test('sharing ordinary attachments preserves their original URI without staging', async () => {
  const h = harness();
  const attachment = `${cacheDirectory}attachment.jpg`;
  await h.save.shareFile(attachment, 'image/jpeg');
  assert.deepEqual(h.operations, ['share']);
  assert.deepEqual(h.shares, [{ uri: attachment, mimeType: 'image/jpeg' }]);
});

test('iOS save retains its native share sheet and never requests an Android folder', async () => {
  const h = harness({ platform: 'ios' });
  assert.equal(await h.save.saveFileToDevice(printUri, 'recipe.pdf', 'application/pdf', pdfContents), 'shared');
  assert.deepEqual(h.operations, ['share']);
  assert.equal(h.shares[0].uri, printUri);
});

test('the themed save menu forwards producer bytes and reports success only after the write', async () => {
  const h = harness({ readError: new Error("Location isn't readable") });
  h.save.promptSaveOrShare(printUri, 'recipe.pdf', 'application/pdf', pdfContents);
  assert.deepEqual(h.operations, []);
  await h.notices[0].actions?.find((action) => action.text === 'common.saveToDevice')?.onPress?.();
  assert.equal(h.writes[0].contents, pdfContents);
  assert.equal(h.notices[1].title, 'common.savedTitle');
});

test('the themed share action forwards producer bytes to the scoped share file', async () => {
  const h = harness();
  h.save.promptSaveOrShare(printUri, 'recipe.pdf', 'application/pdf', pdfContents);
  await h.notices[0].actions?.find((action) => action.text === 'common.share')?.onPress?.();
  assert.equal(h.shares[0].uri.startsWith(cacheDirectory), true);
  assert.equal(h.notices.length, 1, 'Sharing must not announce a file saved to a destination');
});

test('a failed scoped cache write never opens the share sheet', async () => {
  const h = harness({ writeError: new Error('Cache full') });
  await assert.rejects(h.save.shareFile(printUri, 'application/pdf', pdfContents), /Cache full/);
  assert.equal(h.shares.length, 0);
  assert.deepEqual(h.removed, [h.writes[0].uri]);
  assert.equal(h.writes[0].uri.startsWith(cacheDirectory), true);
});

test('the save menu reports a failed write without claiming that the file was saved', async () => {
  const h = harness({ writeError: new Error('Storage full') });
  h.save.promptSaveOrShare(printUri, 'recipe.pdf', 'application/pdf', pdfContents);
  await h.notices[0].actions?.find((action) => action.text === 'common.saveToDevice')?.onPress?.();
  assert.equal(h.notices[1].title, 'common.saveFailedTitle');
  assert.equal(h.notices[1].message, 'Storage full');
  assert.deepEqual(h.removed, [destination]);
});
