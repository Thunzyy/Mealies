import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import type { ImageURISource } from 'react-native';
import type { RecipeSummary } from '../src/types';

interface ElementProps { source?: ImageURISource; onError?: () => void }
interface Node { type: string; props: ElementProps }
interface RowProps { recipe: RecipeSummary; serverUrl: string; token: string; children: null }
interface ComponentExports { default?: (props: RowProps) => Node }
const recipe: RecipeSummary = { id: 'synthetic', image: 'v1', name: 'Synthetic', slug: 'synthetic', userId: 'test', groupId: 'test', tags: [], recipeCategory: [] };

function harness() {
  let failed: string | undefined;
  const requests: Array<{ uri: string | undefined; token: string }> = [];
  const exports: ComponentExports = {};
  let nodes: Node[] = [];
  const element = (type: string, props: ElementProps) => { const node = { type, props }; nodes.push(node); return node; };
  const dependencies = new Map(Object.entries({
    react: { useState: () => [failed, (value: string) => { failed = value; }] },
    'react/jsx-runtime': { jsx: element, jsxs: element },
    'react-native': { Image: 'Image', View: 'View', Text: 'Text', StyleSheet: { absoluteFill: {} },
      useWindowDimensions: () => ({ width: 600, fontScale: 1 }) },
    './AppIcon': { default: 'Icon' }, './MealLabel': { default: 'MealLabel' },
    '../hooks/useAuthenticatedImage': { useAuthenticatedImage: (uri: string | undefined, token: string) => {
      requests.push({ uri, token }); return uri ? { uri, headers: { Authorization: `Bearer ${token}` } } : undefined;
    } },
    '../lib/mealieApi': { recipeImageUrl: (server: string, id: string, version: string) => `${server}/${id}/${version}` },
    '../theme': { corners: {}, typography: { size: {}, weight: {} }, useTheme: () => ({ colors: {} }), useThemedStyles: () => ({}) },
  }));
  const js = ts.transpileModule(readFileSync('src/components/WeekRecipeRow.tsx', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInNewContext(js, { exports, require: (name: string) => {
    const dependency = dependencies.get(name);
    if (!dependency) throw new Error(`Unexpected dependency ${name}`);
    return dependency;
  } });
  return { requests, render: (item = recipe) => {
    nodes = [];
    exports.default!({ recipe: item, serverUrl: 'https://example.invalid', token: 'synthetic-token', children: null });
    return nodes.filter(node => node.type === 'Image');
  } };
}

test('preview photo uses credentials supplied outside the dialog portal and the real recipe version', () => {
  const h = harness();
  const image = h.render()[0];
  assert.deepEqual(h.requests, [{ uri: 'https://example.invalid/synthetic/v1', token: 'synthetic-token' }]);
  assert.deepEqual(image.props.source, { uri: 'https://example.invalid/synthetic/v1', headers: { Authorization: 'Bearer synthetic-token' } });
});

test('missing or failed photographs keep the placeholder; replacing the recipe can display its own photo', () => {
  const h = harness();
  assert.equal(h.render({ ...recipe, image: undefined }).length, 0);
  const photo = h.render()[0];
  photo.props.onError!();
  assert.equal(h.render().length, 0);
  assert.equal(h.render({ ...recipe, id: 'replacement', image: 'v2' }).length, 1);
});
