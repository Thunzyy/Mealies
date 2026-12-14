import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as headerActions from '../src/lib/headerActions';
import * as rollingSlots from '../src/lib/rollingSlots';
import { ACCENT_PILL_HEIGHT, CHIP_GAP, CHIP_HEIGHT, MIN_TOUCH, PILL_HEIGHT, verticalHitSlop } from '../src/components/norish/touchArea';

type Child = Element | string | number | boolean | null | undefined | Child[];
interface Props {
  children?: Child; label?: string; icon?: string; disabled?: boolean; accessibilityLabel?: string;
  accessibilityState?: { disabled?: boolean; busy?: boolean }; onPress?: () => void;
}
interface Element { type: string | ((props: Props) => Element); props: Props }
interface AlertButton { text?: string; style?: string; disabled?: boolean; onPress?: () => void }
type AlertCall = [string, string | undefined, AlertButton[], { presentation?: string }];

const jsx = (type: Element['type'], props: Props): Element => ({ type, props });

/** Runs a component's module with stubbed imports; its exports land on `exports`. */
function load<T extends object>(file: string, dependencies: Map<string, unknown>, exports: T): T {
  const source = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  dependencies.set('react/jsx-runtime', { jsx, jsxs: jsx, Fragment: 'Fragment' });
  vm.runInNewContext(source, { exports, require: (id: string) => {
    assert.ok(dependencies.has(id), `Unexpected runtime dependency: ${id}`);
    return dependencies.get(id);
  } });
  return exports;
}

const nodes = (child: Child): Element[] => {
  if (Array.isArray(child)) return child.flatMap(nodes);
  // eslint-disable-next-line anti-slop/no-runtime-typeof -- JSX children can be primitive values.
  return child && typeof child === 'object' ? [child, ...nodes(child.props.children)] : [];
};

type ModalHeaderProps = { title: string; onClose: () => void; confirm?: headerActions.HeaderConfirm; secondary?: headerActions.HeaderAction[] };

function modalHeader() {
  const alerts: AlertCall[] = [];
  const refs: Array<{ current: unknown }> = [];
  let cursor = 0;
  const react = { useRef: <T,>(initial: T) => { const index = cursor++; refs[index] ??= { current: initial }; return refs[index]; } };
  const module = load<{ ModalHeader?: (props: ModalHeaderProps) => Element }>('src/components/norish/ModalHeader.tsx', new Map<string, unknown>(Object.entries({
    react,
    'react-native': { ActivityIndicator: 'ActivityIndicator', StyleSheet: { create: () => ({}) }, Text: 'Text', View: 'View' },
    'react-i18next': { useTranslation: () => ({ t: (key: string) => key }) },
    '../CloseButton': { __esModule: true, default: 'CloseButton', HeaderIconButton: 'HeaderIconButton', HeaderConfirmButton: 'HeaderConfirmButton' },
    '../../lib/appAlert': { AppAlert: { alert: (...args: AlertCall) => { alerts.push(args); } } },
    '../../lib/headerActions': headerActions,
    '../../theme': { layout: { touchTarget: 48 }, useTheme: () => ({ colors: {} }), useThemedStyles: () => ({}) },
  })), {});
  const render = (props: ModalHeaderProps) => { cursor = 0; assert.ok(module.ModalHeader); return nodes(module.ModalHeader(props)); };
  return { alerts, render };
}

test('a header item holds while its promise is pending: further presses do nothing until it settles', async () => {
  const run = headerActions.createHeaderRunner();
  let calls = 0;
  let settle: () => void = () => {};
  const save = { onPress: () => { calls++; return new Promise<void>(resolve => { settle = resolve; }); } };
  assert.equal(run(save), true);
  assert.equal(run(save), false);
  assert.equal(run({ onPress: () => { calls++; } }), false, 'another item waits too');
  assert.equal(calls, 1);
  settle(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(run(save), true);
  assert.equal(calls, 2);
  const failing = headerActions.createHeaderRunner();
  let fail: (error: Error) => void = () => {};
  failing({ onPress: () => new Promise<void>((_, reject) => { fail = reject; }) });
  fail(new Error('synthetic')); await new Promise(resolve => setImmediate(resolve));
  assert.equal(failing({ onPress: () => { calls++; } }), true, 'a failure releases the item');
  assert.equal(run({ onPress: () => { calls++; }, disabled: true }), false);
  assert.equal(run({ onPress: () => { calls++; }, loading: true }), false);
});

test('ModalHeader: one confirm capsule without an icon, guarded while its promise is pending', async () => {
  const header = modalHeader();
  let writes = 0;
  let settle: () => void = () => {};
  const props: ModalHeaderProps = { title: 'Portions', onClose: () => undefined,
    confirm: { label: 'Apply', onPress: () => { writes++; return new Promise<void>(resolve => { settle = resolve; }); } } };
  const confirm = () => {
    const found = header.render(props).find(node => node.type === 'HeaderConfirmButton');
    assert.ok(found?.props.onPress);
    return found;
  };
  assert.equal(confirm().props.label, 'Apply');
  assert.equal(confirm().props.icon, undefined, 'lean UI: no icon on a text confirm');
  confirm().props.onPress?.(); confirm().props.onPress?.();
  assert.equal(writes, 1);
  settle(); await new Promise(resolve => setImmediate(resolve));
  confirm().props.onPress?.();
  assert.equal(writes, 2);
  const disabled = header.render({ ...props, confirm: { label: 'Apply', disabled: true, onPress: () => { writes++; } } })
    .find(node => node.type === 'HeaderConfirmButton');
  assert.equal(disabled?.props.disabled, true);
});

test('ModalHeader: one secondary action is an icon button, several fold into one menu', () => {
  const header = modalHeader();
  const pressed: string[] = [];
  const action = (label: string, icon: 'trash' | 'copy' | 'share'): headerActions.HeaderAction =>
    ({ label, icon, onPress: () => { pressed.push(label); } });
  assert.deepEqual(headerActions.secondaryLayout([]), { kind: 'none' });
  const single = header.render({ title: 'List', onClose: () => undefined, secondary: [action('Delete', 'trash')] })
    .filter(node => node.type === 'HeaderIconButton');
  assert.deepEqual(single.map(node => [node.props.icon, node.props.label]), [['trash', 'Delete']]);
  single[0].props.onPress?.();
  assert.deepEqual(pressed, ['Delete']);

  const several = header.render({ title: 'List', onClose: () => undefined,
    secondary: [action('Copy', 'copy'), action('Share', 'share'), action('Delete', 'trash')] })
    .filter(node => node.type === 'HeaderIconButton');
  assert.equal(several.length, 1, 'one ellipsis for all of them');
  assert.deepEqual([several[0].props.icon, several[0].props.label], ['more', 'common.moreActions']);
  several[0].props.onPress?.();
  assert.equal(header.alerts.length, 1);
  const [, message, buttons, options] = header.alerts[0];
  assert.equal(message, undefined);
  assert.equal(options.presentation, 'menu');
  assert.deepEqual(Array.from(buttons, button => button.text), ['Copy', 'Share', 'Delete', 'common.cancel']);
  buttons[1].onPress?.();
  assert.deepEqual(pressed, ['Delete', 'Share']);
});

test('the sheet header is ModalHeader, and the single-confirm sheets hand it a confirm', () => {
  const sheet = readFileSync('src/components/AppSheet.tsx', 'utf8');
  assert.match(sheet, /<ModalHeader title=\{title\} subtitle=\{subtitle\} back=\{Boolean\(onBack\)\} closable=\{!busy\}/);
  for (const file of ['src/components/PortionDialog.tsx', 'src/components/ShoppingQuantityDialog.tsx', 'src/components/ShoppingAssignmentDialog.tsx',
    'src/components/ShoppingAddSheet.tsx']) {
    const source = readFileSync(file, 'utf8');
    assert.match(source, /<AppSheet [\s\S]{0,300}?confirm=\{\{ label: t\(/, file);
    assert.doesNotMatch(source, /actions=\{<ActionButton/, file);
  }
  assert.match(readFileSync('src/screens/RecipeDetailScreen.tsx', 'utf8'), /confirm=\{shoppingDestination && !listPickerLoading && !listPickerError \? \{ label: t\('recipeDetail\.confirmAddToListAction'\)/);
});

function rollingText(reduced: boolean) {
  const module = load<{ RollingText?: (props: { value: string; rising: boolean }) => Element }>('src/components/norish/RollingText.tsx', new Map<string, unknown>(Object.entries({
    'react-native': { StyleSheet: { create: () => ({}) }, Text: 'Text', View: 'View' },
    'react-native-reanimated': { __esModule: true, default: { Text: 'Animated.Text' }, LayoutAnimationConfig: 'LayoutAnimationConfig',
      useSharedValue: () => ({ get: () => 0, set: () => undefined }), withSpring: (value: number) => value },
    '../../hooks/useReducedMotion': { useReducedMotion: () => reduced },
    '../../lib/rollingSlots': rollingSlots,
  })), {});
  return (props: { value: string; rising: boolean }) => { assert.ok(module.RollingText); return module.RollingText(props); };
}

test('AnimatedNumber changes at once under Reduce Motion, rolls its digits otherwise', () => {
  const still = rollingText(true)({ value: '12', rising: true });
  assert.equal(still.type, 'Text');
  assert.equal(still.props.children, '12');
  const rolling = rollingText(false)({ value: '12', rising: true });
  assert.equal(rolling.type, 'View');
  assert.equal(rolling.props.accessibilityLabel, '12', 'read as one number');
  const config = nodes(rolling).find(node => node.type === 'LayoutAnimationConfig');
  assert.equal(nodes(config?.props.children).length, 2, 'one slot a character');
  assert.deepEqual(rollingSlots.toSlots('4 ½', 5, 'right', ' '), [' ', ' ', '4', ' ', '½']);
  assert.equal(rollingSlots.valueMagnitude('1,5'), 1.5);
  assert.equal(rollingSlots.valueMagnitude('none'), 0);
  const number = readFileSync('src/components/norish/AnimatedNumber.tsx', 'utf8');
  assert.match(number, /setRising\(valueMagnitude\(value\) >= valueMagnitude\(previous\)\)/);
  const servings = readFileSync('src/components/norish/ServingsStepper.tsx', 'utf8');
  assert.match(servings, /<AnimatedNumber value=\{servings\}/);
  assert.match(servings, /accessibilityLabel=\{`\$\{t\('portions\.edit'\)\}: \$\{servings\}`\}/, 'the count is still spoken');
  assert.match(servings, /accessible accessibilityLabel=\{servings\} accessibilityLiveRegion="polite"/);
});

test('pills and chips look like Norish (34 / 36 pt) yet keep a 44 pt touch area', () => {
  assert.equal(PILL_HEIGHT, 34);
  assert.equal(ACCENT_PILL_HEIGHT, 36);
  assert.equal(CHIP_HEIGHT, 36);
  for (const height of [PILL_HEIGHT, ACCENT_PILL_HEIGHT, CHIP_HEIGHT]) {
    const slop = verticalHitSlop(height);
    assert.ok(height + slop.top + slop.bottom >= MIN_TOUCH, `${height} pt reaches ${MIN_TOUCH}`);
    assert.equal(slop.left + slop.right, 0, 'neighbours in a row never share a touch');
  }
  const chipSlop = verticalHitSlop(CHIP_HEIGHT);
  assert.ok(chipSlop.top + chipSlop.bottom <= CHIP_GAP && CHIP_GAP >= 8, 'wrapped chip lines keep their areas apart');
  const pill = readFileSync('src/components/norish/PillButton.tsx', 'utf8');
  assert.match(pill, /hitSlop=\{tone === 'accent' \? ACCENT_SLOP : PILL_SLOP\}/);
  assert.match(pill, /pill: \{ minHeight: PILL_HEIGHT,/);
  assert.match(pill, /accent: \{ minHeight: ACCENT_PILL_HEIGHT,/);
  const chip = readFileSync('src/components/norish/ToggleChip.tsx', 'utf8');
  assert.match(chip, /hitSlop=\{CHIP_SLOP\}/);
  assert.match(chip, /chip: \{ minHeight: CHIP_HEIGHT,/);
  assert.match(chip, /row: \{ flexDirection: 'row', flexWrap: 'wrap', gap: CHIP_GAP \}/);
  assert.match(readFileSync('src/components/ActionButton.tsx', 'utf8'), /minHeight: layout\.touchTarget, minWidth: layout\.touchTarget/, 'the form button keeps its size');
});

test('a compact ActionButton is the round icon button, so it always carries an icon', async () => {
  const { readdirSync } = await import('node:fs');
  const { join } = await import('node:path');
  const files = (function walk(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(join(dir, entry.name))
      : entry.name.endsWith('.tsx') ? [join(dir, entry.name)] : []);
  })('src');
  const labelOnly = files.flatMap(file => [...readFileSync(file, 'utf8').matchAll(/<ActionButton\b([\s\S]*?)\/>/g)]
    .filter(([, props]) => /\bcompact\b(?!\s*=\s*\{false\})/.test(props) && !/\b(icon|leading)=/.test(props))
    .map(([element]) => `${file}: ${element.slice(0, 80)}`));
  assert.deepEqual(labelOnly, [], 'a label-only chip shows as an empty circle: use ToggleChip instead');
  assert.match(readFileSync('src/components/ShoppingAddSheet.tsx', 'utf8'), /<ToggleChip key=\{value\} label=/,
    'the add sheet\'s categories are Norish chips');
});

test("the header confirm is Norish's prominent capsule, and the filters' Clear all its secondary item", () => {
  const buttons = readFileSync('src/components/CloseButton.tsx', 'utf8');
  const confirm = buttons.slice(buttons.indexOf('export function HeaderConfirmButton'));
  assert.match(confirm, /<PressableScale/);
  assert.match(confirm, /destructive \? styles\.plain : \{ backgroundColor: colors\.primary \}/);
  assert.doesNotMatch(confirm.slice(0, confirm.indexOf('\nconst styles')), /<AppIcon/, 'text only');
  const filters = readFileSync('src/components/RecipeFilterModal.tsx', 'utf8');
  assert.match(filters, /secondary=\{\[\{ label: t\('common\.clearAll'\), icon: 'reset', onPress: clearAll \}\]\}/);
  assert.doesNotMatch(filters, /<ActionButton compact icon="reset"/, 'no raised pill beside Close');
  for (const file of ['src/components/CloudflareSessionProvider.tsx', 'src/components/ImageViewerModal.tsx'])
    assert.doesNotMatch(readFileSync(file, 'utf8'), /<ActionButton/, `${file}: use shared header items`);
});

test('full pages enter once, reverse on return and stay still with reduced motion', () => {
  const starts: number[] = [];
  let reduced = false;
  const previous = { current: undefined };
  let position = 0;
  const offset = { get: () => position, set: (value: number) => { position = value; } };
  const page = load('src/components/PageEntrance.tsx', new Map<string, unknown>([
    ['react', { useRef: () => previous, useLayoutEffect: (run: () => void) => run() }],
    ['react-native', { StyleSheet: { create: <T,>(styles: T) => styles }, useWindowDimensions: () => ({ width: 390 }) }],
    ['react-native-reanimated', {
      default: { View: 'Animated' }, Easing: { bezier: () => null },
      useSharedValue: () => offset, useAnimatedStyle: (read: () => object) => read(),
      withTiming: (target: number) => { starts.push(position); return target; },
    }],
    ['../hooks/useReducedMotion', { useReducedMotion: () => reduced }],
  ]), { default: (_props: { nested: boolean }) => {} });
  page.default({ nested: false });
  page.default({ nested: false });
  page.default({ nested: true });
  page.default({ nested: false });
  assert.deepEqual(starts, [1, 1, -1]);
  reduced = true;
  page.default({ nested: true });
  assert.equal(starts.length, 3);
  assert.equal(position, 0);
});
