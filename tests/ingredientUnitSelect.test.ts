import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import type { RecipeUnit } from '../src/types';
import { changeIngredientUnit, commonIngredientUnits, ingredientRecordUnitLabel, parseIngredientQuantity, type IngredientFields } from '../src/lib/ingredientEditing';

interface Option { value: string; label?: string }
interface Props { value?: string | IngredientFields | Option; label?: string; children?: Node[] | string; accessibilityLabel?: string;
  presentation?: string; numberOfLines?: number; disabled?: boolean;
  onChange?: (patch: Partial<IngredientFields>) => void; onOpenChange?: (open: boolean) => void;
  onValueChange?: (option: Option) => void; onChangeText?: (text: string) => void; onPress?: () => void }
function SelectRoot() {}
type NodeType = string | typeof SelectRoot;
interface Node { type: NodeType; props: Props }
interface ComponentProps { value: IngredientFields; index: number; onChange: (patch: Partial<IngredientFields>) => void }
interface ModuleExports { default?: (props: ComponentProps) => Node }
type HookState = string | boolean | number | RecipeUnit[];
const program = ts.transpileModule(readFileSync('src/components/IngredientFields.tsx', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
function harness(value: IngredientFields) {
  const slots: HookState[] = []; let cursor = 0; let nodes: Node[] = [];
  let deps: readonly (boolean | number)[] = []; let cleanup: (() => void) | undefined;
  const effects: Array<() => (() => void) | void> = [];
  const requests: Array<{ resolve: (value: { items: RecipeUnit[] }) => void; reject: (error: Error) => void }> = [];
  const updates: Partial<IngredientFields>[] = [];
  const Select = Object.assign(SelectRoot, Object.fromEntries(['Trigger', 'Portal', 'Overlay', 'Content', 'Item', 'ItemLabel', 'ItemIndicator'].map(name => [name, name])));
  const jsx = (type: NodeType, props: Props) => { const node = { type, props }; nodes.push(node); return node; };
  const exports: ModuleExports = {};
  const context = vm.createContext({ exports, require: (name: string) => {
    if (name === 'react') return {
      useState: (initial: HookState) => { const index = cursor++; if (!(index in slots)) slots[index] = initial;
        return [slots[index], (next: HookState | ((previous: HookState) => HookState)) => {
          // SAFETY: React setters accept a value or updater; the mocked slot was initialized above.
          // eslint-disable-next-line anti-slop/no-runtime-typeof
          slots[index] = typeof next === 'function' ? next(slots[index]) : next;
        }]; },
      useEffect: (effect: () => (() => void) | void, next: readonly (boolean | number)[]) => {
        if (next.length !== deps.length || next.some((item, index) => item !== deps[index])) {
          cleanup?.(); deps = next; effects.push(effect);
        }
      },
    };
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'Fragment' };
    if (name === 'react-native-safe-area-context') return { useSafeAreaInsets: () => ({ top: 24, bottom: 24 }) };
    if (name === 'react-native') return { useWindowDimensions: () => ({ height: 800, width: 400 }), Keyboard: { dismiss: () => {} }, ScrollView: 'ScrollView', View: 'View', Text: 'Text', ActivityIndicator: 'ActivityIndicator', StyleSheet: {} };
    if (name === 'heroui-native/select') return { Select };
    if (name === 'heroui-native/input') return { Input: 'Input' };
    if (name === 'react-i18next') return { useTranslation: () => ({ t: (key: string) => key }) };
    if (name === '../lib/mealieApi') return { api: { getUnits: () => new Promise<{ items: RecipeUnit[] }>((resolve, reject) => requests.push({ resolve, reject })) } };
    if (name === '../lib/ingredientEditing') return { changeIngredientUnit, commonIngredientUnits, ingredientRecordUnitLabel, parseIngredientQuantity };
    if (name === '../theme') return { useTheme: () => ({ colors: {} }), useThemedStyles: () => ({}), typography: {} };
    assert.ok(['./AppIcon', './ActionButton', './SearchField', './FormField', './IngredientQuantitySelect'].includes(name), name);
    return { __esModule: true, default: name.slice(2) };
  } });
  vm.runInContext(program, context);
  const render = () => {
    nodes = []; cursor = 0; exports.default!({ value, index: 0, onChange: patch => updates.push(patch) });
    while (effects.length) cleanup = effects.shift()!() ?? undefined;
    return nodes;
  };
  const find = (type: NodeType) => { const node = nodes.find(node => node.type === type); assert.ok(node, String(type)); return node.props; };
  return { render, find, Select, updates, requests };
}
const drain = () => new Promise<void>(resolve => setImmediate(resolve));

test('actual row orders quantity, full unit dropdown and ingredient; opening/closing does not edit the recipe', async () => {
  const ui = harness({ quantity: '1', unit: 'pincée', name: 'sel', note: '', unitRecord: { id: 'pinch-id', name: 'pincée' } });
  const nodes = ui.render();
  assert.ok(nodes.findIndex(node => node.type === 'IngredientQuantitySelect') < nodes.findIndex(node => node.type === ui.Select));
  assert.ok(nodes.findIndex(node => node.type === ui.Select) < nodes.findIndex(node => node.type === 'Input'));
  assert.equal(ui.find('Content').presentation, 'dialog');
  const label = nodes.find(node => node.type === 'Text' && node.props.children === 'pincée');
  assert.ok(label); assert.equal(label.props.numberOfLines, undefined);
  assert.equal(ui.requests.length, 0);
  ui.find(ui.Select).onOpenChange!(true); ui.render(); assert.equal(ui.requests.length, 1);
  ui.find(ui.Select).onOpenChange!(false); ui.render();
  ui.requests[0].resolve({ items: [{ id: 'late', name: 'gousse' }] }); await drain();
  assert.deepEqual(ui.updates, []);
  assert.ok(!ui.render().some(node => node.type === 'Item' && node.props.label === 'gousse'));
});

test('actual unit menu preserves server identities and converts only within the same dimension', async () => {
  const g = { id: 'g-id', name: 'gramme', abbreviation: 'g' }, kg = { id: 'kg-id', name: 'kilogramme', abbreviation: 'kg' };
  const ui = harness({ quantity: '250', unit: 'g', name: 'farine', note: '', unitRecord: g });
  ui.render(); ui.find(ui.Select).onOpenChange!(true); ui.render();
  ui.requests[0].resolve({ items: [g, kg] }); await drain(); ui.render();
  ui.find(ui.Select).onValueChange!({ value: 'kg' });
  assert.equal(ui.updates[0].quantity, '0.25'); assert.equal(ui.updates[0].unitRecord?.id, 'kg-id');
  assert.equal(ui.updates[0].name, undefined);
  ui.find(ui.Select).onValueChange!({ value: '' });
  assert.equal(ui.updates[1].unit, ''); assert.equal(ui.updates[1].unitRecord, undefined);
  assert.equal(ui.updates[1].quantity, '250');
});
