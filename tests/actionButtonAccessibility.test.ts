import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { lightColors } from '../src/theme/palettes';
import { corners, layout, motion, typography } from '../src/theme/tokens';

interface Props { icon?: string; primary?: boolean; appearance?: 'plain' | 'row'; tone?: 'danger'; label: string; onPress: () => void; expanded?: boolean; selected?: boolean; loading?: boolean; disabled?: boolean }
interface Element { props: { children: { props: { children: Element[] } }; color: string; style: { color: string }[]; accessibilityState: { expanded?: boolean; selected?: boolean; busy: boolean; disabled: boolean }; onPress: () => void } }
interface ButtonModule { default: (props: Props) => Element }
const source = ts.transpileModule(readFileSync('src/components/ActionButton.tsx', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const jsx = (type: string, props: Element['props']) => ({ type, props });
const theme = { colors: { ...lightColors, accentText: '#76395F', accentIcon: '#3A5888' } };
const dependencies = new Map<string, unknown>(Object.entries({
  'react/jsx-runtime': { jsx, jsxs: jsx },
  'react-native': { ActivityIndicator: 'Spinner', StyleSheet: { create: () => ({}) } },
  'heroui-native/button': { Button: { Label: 'ButtonLabel' } },
  './AppIcon': { default: 'Icon' },
  '../theme': { corners, layout, motion, typography, useTheme: () => theme, useThemedStyles: () => ({}) },
}));
const exports = {};
vm.runInNewContext(source, { exports, require: (name: string) => {
  assert.ok(dependencies.has(name), `Unexpected dependency: ${name}`);
  return dependencies.get(name);
} });
// SAFETY: the actual shared button is evaluated with only rendering boundaries replaced.
const module = exports as ButtonModule;

test('expanded menu state preserves selection, loading and disabled announcements together', () => {
  const button = module.default({ label: 'Synthetic menu', onPress: () => {}, expanded: true, selected: true, loading: true });
  assert.equal(button.props.accessibilityState.expanded, true);
  assert.equal(button.props.accessibilityState.selected, true);
  assert.equal(button.props.accessibilityState.busy, true);
  assert.equal(button.props.accessibilityState.disabled, true);
});

test('collapsed and ordinary actions retain their own state and callback', () => {
  let presses = 0;
  const onPress = () => { presses++; };
  const collapsed = module.default({ label: 'Synthetic collapsed', onPress, expanded: false, disabled: true });
  assert.equal(collapsed.props.accessibilityState.expanded, false);
  assert.equal(collapsed.props.accessibilityState.disabled, true);
  assert.equal(collapsed.props.accessibilityState.busy, false);
  const ordinary = module.default({ label: 'Synthetic action', onPress });
  assert.equal(ordinary.props.accessibilityState.expanded, undefined);
  ordinary.props.onPress();
  assert.equal(presses, 1);
});

test('selected labels and icons use separate tones while primary pills keep inverse text', () => {
  const props = { label: 'Mode', icon: 'moon', onPress: () => {} };
  const button = module.default({ ...props, selected: true });
  const content = button.props.children;
  const [icon, label] = content.props.children;
  assert.equal(icon.props.color, theme.colors.accentIcon);
  assert.equal(label.props.style.at(-1)?.color, theme.colors.accentText);
  const filled = module.default({ ...props, primary: true }).props.children;
  assert.equal(filled.props.children[0].props.color, theme.colors.textInverse);
  assert.equal(filled.props.children[1].props.style.at(-1)?.color, theme.colors.textInverse);
});
