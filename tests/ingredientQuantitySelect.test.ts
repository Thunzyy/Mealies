import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { parseIngredientQuantity } from '../src/lib/ingredientEditing';

interface Option { value: string; label?: string }
interface Props { value?: string | Option; label?: string; accessibilityLabel?: string; presentation?: string; disabled?: boolean;
  onChange?: (quantity: string) => void; onOpenChange?: (open: boolean) => void; onValueChange?: (option: Option) => void;
  onChangeText?: (text: string) => void; onClose?: () => void; onPress?: () => void }
function SelectRoot() {}
type NodeType = string | typeof SelectRoot;
interface Node { type: NodeType; props: Props }
interface ModuleExports { default?: (props: Props) => Node }
type HookState = string | boolean;
const program = ts.transpileModule(readFileSync('src/components/IngredientQuantitySelect.tsx', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
function harness(value: string) {
  const slots: HookState[] = []; let cursor = 0; let nodes: Node[] = []; let dismissed = 0;
  const updates: string[] = [];
  const Select = Object.assign(SelectRoot, Object.fromEntries(['Trigger', 'Portal', 'Overlay', 'Content', 'Item', 'ItemLabel', 'ItemIndicator'].map(name => [name, name])));
  const jsx = (type: NodeType, props: Node['props']) => { const node = { type, props }; nodes.push(node); return node; };
  const exports: ModuleExports = {};
  const context = vm.createContext({ exports, require: (name: string) => {
    if (name === 'react') return { useState: (initial: HookState) => {
      const index = cursor++; if (!(index in slots)) slots[index] = initial;
      return [slots[index], (next: HookState) => { slots[index] = next; }];
    } };
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'Fragment' };
    if (name === 'react-native-safe-area-context') return { useSafeAreaInsets: () => ({ top: 24, bottom: 24 }) };
    if (name === 'react-native') return { useWindowDimensions: () => ({ height: 800, width: 400 }), Keyboard: { dismiss: () => { dismissed++; } }, ScrollView: 'ScrollView', Text: 'Text', StyleSheet: {} };
    if (name === 'heroui-native/select') return { Select };
    if (name === 'react-i18next') return { useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'fr' } }) };
    if (name === '../lib/ingredientEditing') return { parseIngredientQuantity };
    if (name === '../theme') return { fieldSurface: () => ({}), useThemedStyles: () => ({}), typography: { size: { md: 16, sm: 14 } } };
    assert.ok(['./AppIcon', './ActionButton', './FormDialog', './FormField'].includes(name), name);
    return { __esModule: true, default: name.slice(2) };
  } });
  vm.runInContext(program, context);
  const render = () => { nodes = []; cursor = 0; exports.default!({ value, label: 'Quantity 1', onChange: (next: string) => updates.push(next) }); return nodes; };
  const find = (type: NodeType) => { const node = nodes.find(node => node.type === type); assert.ok(node, String(type)); return node.props; };
  return { render, find, Select, updates, get dismissed() { return dismissed; } };
}

test('real quantity dropdown chooses presets and empty amounts without changing an ingredient name or unit', () => {
  const ui = harness('137.5'); ui.render();
  assert.equal(ui.find('Trigger').accessibilityLabel, 'Quantity 1');
  assert.equal(ui.find('Content').presentation, 'dialog');
  ui.find(ui.Select).onOpenChange!(true); assert.equal(ui.dismissed, 1);
  ui.find(ui.Select).onValueChange!({ value: '250', label: '250' });
  assert.deepEqual(ui.updates, ['250']);
  ui.render();
  ui.find(ui.Select).onValueChange!({ value: '__none' });
  assert.deepEqual(ui.updates, ['250', '']);
});

test('custom amount draft cancels losslessly and validates fractions/commas before explicit apply', () => {
  const ui = harness('250'); ui.render();
  const custom = () => { ui.find(ui.Select).onValueChange!({ value: '__custom' }); ui.render(); };
  custom();
  ui.find('FormField').onChangeText!('1,5'); ui.render();
  ui.find('FormDialog').onClose!(); ui.render(); assert.deepEqual(ui.updates, []);
  custom(); assert.equal(ui.find('FormField').value, '250');
  ui.find('FormField').onChangeText!('1,'); ui.render();
  assert.equal(ui.find('ActionButton').disabled, true);
  ui.find('ActionButton').onPress!(); assert.deepEqual(ui.updates, []);
  ui.find('FormField').onChangeText!('1/2'); ui.render();
  ui.find('ActionButton').onPress!(); ui.render();
  assert.deepEqual(ui.updates, ['1/2']);
  assert.ok(!ui.render().some(node => node.type === 'FormDialog'));
});
