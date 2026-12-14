import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { Children, isValidElement, type ReactNode } from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import type { ShoppingRequestScope } from '../src/lib/mealieApi';
import type { UserProfile } from '../src/types';

interface Control { label?: string; items?: { id: string; name: string }[]; contentScroll?: boolean; fullScreen?: boolean; page?: boolean;
  footer?: ReactNode; children?: ReactNode; onPress?: () => void; onClose?: () => void }
interface ScreenModule { default?: Screen }
type Screen = (props: { scope: ShoppingRequestScope; user: UserProfile; onClose: () => void; openRecipe: () => void }) => ReactNode;

const scope: ShoppingRequestScope = { serverUrl: 'https://example.invalid', token: 'fixture', isCurrent: () => true };

function harness(canOrganize: boolean) {
  const slots: unknown[] = []; let cursor = 0;
  const items = [{ id: 'food-a', name: 'Avocat' }, { id: 'food-b', name: 'Basilic' }];
  const react = {
    useCallback<T>(callback: T) { return callback; },
    useState<T>(initial: T) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      // SAFETY: each slot is only written by the setter created for the same hook index.
      return [slots[index] as T, (value: T) => { slots[index] = value; }] as const;
    },
  };
  const source = ts.transpileModule(readFileSync('src/components/settings/SettingsPhotoBrowser.tsx', 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: false, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const dependencies = new Map<string, unknown>(Object.entries({
    react, 'react/jsx-runtime': jsxRuntime, 'react-i18next': { useTranslation: () => ({ t: (key: string) => key }) },
    '../../lib/settings/dataCatalogApi': { listCatalog: async () => [] }, '../../lib/settings/dataCatalog': { itemName: () => '' },
    '../ActionButton': { default: 'Button' }, '../CatalogPhotoPicker': { CatalogPhotoList: 'List' },
    '../FormDialog': { default: 'Dialog' }, './DataCatalog': { default: 'Manage' },
    './HouseholdControls': { HouseholdLoadState: 'Loading', useHouseholdResource: () => ({ value: items, failed: false, reload() {} }) },
  }));
  const exports: ScreenModule = {};
  vm.runInNewContext(source, { exports, require: (name: string) => { assert.ok(dependencies.has(name), name); return dependencies.get(name); } });
  const screen = exports.default!;
  // SAFETY: the screen reads only `canOrganize` from the user; every other field is passed through untouched.
  const user = { canOrganize } as UserProfile;
  return () => {
    cursor = 0;
    const found: { type: string; props: Control }[] = [];
    const visit = (nodes: ReactNode) => Children.forEach(nodes, node => {
      if (!isValidElement<Control>(node)) return;
      found.push({ type: String(node.type), props: node.props });
      visit(node.props.children); visit(node.props.footer);
    });
    visit(screen({ scope, user, onClose() {}, openRecipe() {} }));
    return found;
  };
}

test('the settings ingredient list fills the window and offers management instead of a recipe lookup', () => {
  const render = harness(true);
  const nodes = render();
  const dialog = nodes.find(node => node.type === 'Dialog');
  assert.equal(dialog?.props.page, true);
  assert.equal(dialog?.props.contentScroll, false);
  assert.deepEqual(nodes.find(node => node.type === 'List')?.props.items?.map(item => item.id), ['food-a', 'food-b']);
  const buttons = nodes.filter(node => node.type === 'Button');
  assert.deepEqual(buttons.map(node => node.props.label), ['nativeAdmin.manageFoods']);
  buttons[0].props.onPress!();
  assert.equal(render()[0].type, 'Manage');
});

test('members without organizer rights see the ingredient list without a management action', () => {
  const nodes = harness(false)();
  assert.equal(nodes.some(node => node.type === 'Button'), false);
  assert.equal(nodes.some(node => node.type === 'List'), true);
});
