import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

test('recipe attachments open the sheet, preview images and return to the list', () => {
  const script = ts.transpileModule(readFileSync('src/components/RecipeAttachments.tsx', 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const state: boolean[] = [];
  let cursor = 0;
  const useState = (initial: boolean) => {
    const index = cursor++;
    return [state[index] ?? initial, (value: boolean) => { state[index] = value; }];
  };
  interface Node {
    type: string;
    props: { visible?: boolean; children?: Node | Node[]; source?: { uri: string }; onPress?: () => void; onClose?: () => void };
  }
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- JSX dispatches local function components and host tags.
  const jsx = (type: string | ((props: Node['props']) => Node), props: Node['props']) => typeof type === 'function' ? type(props) : { type, props };
  const modules = new Map(Object.entries({
    react: { useState },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { Image: 'Image', TouchableOpacity: 'Button', Text: 'Text', View: 'View' },
    'react-i18next': { useTranslation: () => ({ t: String }) },
    '../context/AuthContext': { useAuth: () => ({}) },
    '../hooks/useAuthenticatedImage': { useAuthenticatedImage: (uri?: string) => uri && { uri } },
    '../lib/mealieApi': { isImageFileName: (name: string) => name.endsWith('.png'),
      recipeAssetUrl: (_server: string, id: string, file: string) => id + '/' + file },
    '../theme': { useThemedStyles: () => ({}) },
    './AppSheet': { __esModule: true, default: 'Sheet' },
    './ImageViewerModal': { __esModule: true, default: 'Viewer' },
  }));
  interface ComponentModule { default: (props: { recipeId: string; assets: { fileName: string }[] }) => Node }
  // SAFETY: the transpiled component populates its default export before render.
  const exports = {} as ComponentModule;
  vm.runInNewContext(script, { exports, require: (name: string) => modules.get(name) ?? {} });
  function render() {
    cursor = 0;
    const nodes: Node[] = [];
    function visit(node: Node) {
      if (!node || !node.props || node.props.visible === false) return;
      nodes.push(node);
      const children = node.props.children;
      if (Array.isArray(children)) children.forEach(visit);
      else if (children) visit(children);
    }
    visit(exports.default({ recipeId: 'recipe', assets: [{ fileName: 'notes.pdf' }, { fileName: 'photo.png' }] }));
    return (type: string) => nodes.filter(node => node.type === type).map(node => node.props);
  }
  assert.equal(render()('Sheet').length, 0);
  assert.equal(render()('Image')[0].source?.uri, 'recipe/photo.png');
  render()('Button')[0].onPress!();
  assert.equal(render()('Image').length, 2);
  render()('Button')[2].onPress!();
  render()('Viewer')[0].onClose!();
  assert.equal(render()('Viewer').length, 0);
  render()('Sheet')[0].onClose!();
  assert.equal(render()('Button').length, 1);
});
