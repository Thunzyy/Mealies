import assert from 'node:assert/strict';
import test from 'node:test';
import { isImageFile, photoSourceAt, photoSourceSheet } from '../src/lib/photoSource';
import { clearSessionCache, readSessionCache, sessionCacheKey, writeSessionCache } from '../src/lib/sessionCache';

const labels = { library: 'Photo Library', camera: 'Take Photo', file: 'Choose File', generate: 'Generate image', cancel: 'Cancel' };

test('the iOS sheet lists library, camera and file, with Cancel last', () => {
  assert.deepEqual(photoSourceSheet(labels), { options: ['Photo Library', 'Take Photo', 'Choose File', 'Cancel'], cancelButtonIndex: 3 });
});

test('a tapped sheet button maps to its source; Cancel or a dismissed sheet is nothing', () => {
  assert.equal(photoSourceAt(0), 'library');
  assert.equal(photoSourceAt(1), 'camera');
  assert.equal(photoSourceAt(2), 'file');
  assert.equal(photoSourceAt(3), null);
  assert.equal(photoSourceAt(undefined), null);
});

test('with image generation set up, Generate image comes after the three sources, before Cancel', () => {
  assert.deepEqual(photoSourceSheet(labels, true), { options: ['Photo Library', 'Take Photo', 'Choose File', 'Generate image', 'Cancel'], cancelButtonIndex: 4 });
  assert.equal(photoSourceAt(3, true), 'generate');
  assert.equal(photoSourceAt(4, true), null);
  assert.equal(photoSourceAt(3), null, 'Without it the fourth button is Cancel');
});

test('a chosen file counts as a photo only when it is an image', () => {
  assert.equal(isImageFile('plat.HEIC', undefined), true);
  assert.equal(isImageFile('menu.pdf', 'application/pdf'), false);
  assert.equal(isImageFile('scan', 'image/png'), true);
  assert.equal(isImageFile('notes.txt', undefined), false);
});

test('a settings list is remembered per server and session, and forgotten on sign-out', () => {
  clearSessionCache();
  const mine = sessionCacheKey({ serverUrl: 'https://a', token: 't1' }, 'members');
  const other = sessionCacheKey({ serverUrl: 'https://a', token: 't2' }, 'members');
  writeSessionCache(mine, ['Marine']);
  assert.deepEqual(readSessionCache(mine), ['Marine']);
  assert.equal(readSessionCache(other), undefined);
  assert.equal(readSessionCache(undefined), undefined);
  clearSessionCache();
  assert.equal(readSessionCache(mine), undefined);
});

test('the remembered lists stay bounded', () => {
  clearSessionCache();
  for (let index = 0; index < 60; index++) writeSessionCache(`k${index}`, index);
  assert.equal(readSessionCache('k0'), undefined);
  assert.equal(readSessionCache('k59'), 59);
  clearSessionCache();
});
