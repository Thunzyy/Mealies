import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import test from 'node:test';

const root = resolve(__dirname, '..');
const skipped = new Set(['node_modules', 'dist', '.git', '.wrangler']);
const sourcePattern = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const specifierPatterns = [
  /\b(?:import|export)\s+(?:type\s+)?(?:[^'"`;]*?\s+from\s+)?['"]([^'"]+)['"]/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
];

function filesUnder(path: string): string[] {
  const absolute = resolve(root, path);
  if (!existsSync(absolute)) return [];
  if (statSync(absolute).isFile()) return sourcePattern.test(absolute) ? [absolute] : [];
  return readdirSync(absolute, { withFileTypes: true }).flatMap(entry =>
    skipped.has(entry.name) ? [] : filesUnder(relative(root, join(absolute, entry.name))));
}

function specifiers(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  return specifierPatterns.flatMap(pattern => [...text.matchAll(pattern)].map(match => match[1]));
}

function inside(file: string, folder: string): boolean {
  const path = relative(root, file).split(sep).join('/');
  return path === folder || path.startsWith(folder + '/');
}

/** Files of `from` that import (by a relative path) anything that lives in `target`. */
function filesImporting(from: string[], target: string): string[] {
  return from.flatMap(path => filesUnder(path)).filter(file => specifiers(file).some(specifier =>
    specifier.startsWith('.') && inside(resolve(dirname(file), specifier), target))).map(file => relative(root, file).split(sep).join('/'));
}

function externalImports(folder: string): string[] {
  const names = filesUnder(folder).flatMap(specifiers).filter(specifier => !specifier.startsWith('.'));
  return [...new Set(names.map(name => name.startsWith('node:') ? name : name.startsWith('@') ? name.split('/').slice(0, 2).join('/') : name.split('/')[0]))].sort();
}

test('cms never imports app code and the app never imports cms code', () => {
  assert.deepEqual(filesImporting(['cms/src', 'cms/web', 'cms/scripts', 'cms/tests'], 'src'), []);
  assert.deepEqual(filesImporting(['src', 'tests', 'App.tsx'], 'cms'), []);
});

test('shared contract depends only on zod', () => {
  assert.ok(filesUnder('shared/catalogue-contract').length > 0);
  assert.deepEqual(externalImports('shared/catalogue-contract'), ['zod']);
});
