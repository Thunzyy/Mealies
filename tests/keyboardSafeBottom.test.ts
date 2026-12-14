import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

// React Native's KeyboardAvoidingView (behavior "padding") composes
// { paddingBottom: keyboardOverlap } after the style it receives. With the keyboard
// closed that overlap is 0, so a safe-area paddingBottom passed in its style is
// silently dropped and footers slide under the Android navigation bar.

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}

test('no KeyboardAvoidingView carries the safe-area bottom in its own style', () => {
  const offenders: string[] = [];
  for (const file of sourceFiles('src')) {
    const text = readFileSync(file, 'utf8');
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (node: ts.Node) => {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(source) === 'KeyboardAvoidingView') {
        const style = node.attributes.properties.find(p => ts.isJsxAttribute(p) && p.name.getText(source) === 'style');
        if (style && /paddingBottom/.test(style.getText(source))) {
          offenders.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  assert.deepEqual(offenders, []);
});

type Style = Record<string, string | number>;
interface Props { style?: Style | Style[]; children?: Node; pointerEvents?: string; behavior?: string; bottomInset?: number }
interface Node { type: string; props: Props }
interface Module { default: (props: Props) => Node }

function render(props: Props): Node {
  const program = ts.transpileModule(readFileSync('src/components/SafeKeyboardAvoidingView.tsx', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  const flatten = (style: Style | Style[] | undefined): Style => Array.isArray(style) ? Object.assign({}, ...style) : style ?? {};
  const jsx = (type: string, nodeProps: Props): Node => ({ type, props: nodeProps });
  vm.runInNewContext(program, { exports, require: (name: string) => {
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
    if (name === 'react-native') return { View: 'View', KeyboardAvoidingView: 'KeyboardAvoidingView', StyleSheet: { flatten } };
    throw new Error(`unexpected import ${name}`);
  } });
  // SAFETY: the transpiled component assigned its default export while running above.
  return (exports as Module).default(props);
}

// vm objects come from another realm; compare their plain shape.
const plain = (style: Style | Style[] | undefined) => ({ ...(Array.isArray(style) ? Object.assign({}, ...style) : style) });

test('the safe bottom and the backdrop live on a wrapper outside the keyboard padding', () => {
  const outer = render({ behavior: 'padding', bottomInset: 48, pointerEvents: 'box-none',
    style: [{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', paddingTop: 30, justifyContent: 'center' }] });
  assert.equal(outer.type, 'View');
  assert.deepEqual(plain(outer.props.style), { flex: 1, paddingBottom: 48, backgroundColor: 'rgba(0,0,0,0.4)' });
  assert.equal(outer.props.pointerEvents, 'box-none');
  const inner = outer.props.children!;
  assert.equal(inner.type, 'KeyboardAvoidingView');
  assert.equal(inner.props.behavior, 'padding');
  assert.equal(inner.props.pointerEvents, 'box-none');
  // The backdrop is painted once, and the keyboard padding only has to cover what lies above the inset.
  assert.deepEqual(plain(inner.props.style), { flex: 1, paddingTop: 30, justifyContent: 'center' });
});
