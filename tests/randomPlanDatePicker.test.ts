import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as calendar from '../src/lib/mealPlanCalendar';
import * as civil from '../src/lib/civilDate';

type Child = Element | Child[] | string | boolean | undefined;
interface Element { type: string; props: { children?: Child; footer?: Child; label?: string; disabled?: boolean; selected?: boolean; onPress?: () => void; onClose?: () => void } }
interface PickerModule { default?: (props: { value: string; minDate: string; onChange: (date: string) => void; onClose: () => void }) => Element }
const source = ts.transpileModule(readFileSync('src/components/RandomPlanDatePicker.tsx', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
function harness(value = '2026-12-31', minDate = '2026-12-30') {
  let week: Date | undefined;
  let closed = 0;
  const chosen: string[] = [];
  const jsx = (type: string, props: Element['props']) => ({ type, props });
  const dependencies = new Map<string, unknown>(Object.entries({
    react: { useState: (init: () => Date) => { week ??= init(); return [week, (update: (value: Date) => Date) => { week = update(week!); }]; } },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Text: 'Text', View: 'View', StyleSheet: { create: <T>(styles: T) => styles } },
    'react-i18next': { useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'fr' } }) },
    '../lib/mealPlanCalendar': calendar, '../lib/civilDate': civil, '../theme': { useThemedStyles: () => ({}) },
    './ActionButton': { __esModule: true, default: 'ActionButton' }, './FormDialog': { __esModule: true, default: 'FormDialog' },
  }));
  const exports: PickerModule = {};
  vm.runInNewContext(source, { exports, Date, require: (id: string) => { assert.ok(dependencies.has(id), id); return dependencies.get(id); } });
  const nodes = (child: Child): Element[] => {
    if (Array.isArray(child)) return child.flatMap(nodes);
    // eslint-disable-next-line anti-slop/no-runtime-typeof -- JSX also contains primitive children.
    return child && typeof child === 'object' ? [child, ...nodes(child.props.children), ...nodes(child.props.footer)] : [];
  };
  const render = () => exports.default!({ value, minDate, onChange: date => chosen.push(date), onClose: () => { closed++; } });
  return {
    chosen,
    get closed() { return closed; },
    buttons: () => nodes(render()).filter(node => node.type === 'ActionButton'),
    action(label: string) { const node = this.buttons().find(item => item.props.label === label); assert.ok(node, label); return node; },
  };
}

test('date picker crosses year boundaries, marks the selection and disallows days before the start', () => {
  const h = harness();
  assert.equal(h.action('mealPlan.previousWeek').props.disabled, true);
  assert.equal(h.action('mardi 29 décembre 2026').props.disabled, true);
  h.action('mardi 29 décembre 2026').props.onPress?.();
  assert.deepEqual(h.chosen, []);
  assert.equal(h.action('jeudi 31 décembre 2026').props.selected, true);
  h.action('dimanche 3 janvier 2027').props.onPress?.();
  assert.deepEqual(h.chosen, ['2027-01-03']);
  h.action('mealPlan.nextWeek').props.onPress?.();
  assert.equal(h.action('mealPlan.previousWeek').props.disabled, false);
  h.action('dimanche 10 janvier 2027').props.onPress?.();
  assert.deepEqual(h.chosen, ['2027-01-03', '2027-01-10']);
  h.action('mealPlan.previousWeek').props.onPress?.();
  assert.equal(h.action('jeudi 31 décembre 2026').props.selected, true);
});

test('cancelling the date picker never applies a browsed date', () => {
  const h = harness('2026-10-25', '2026-10-30');
  h.action('mealPlan.nextWeek').props.onPress?.();
  h.action('common.cancel').props.onPress?.();
  assert.equal(h.closed, 1);
  assert.deepEqual(h.chosen, []);
});
