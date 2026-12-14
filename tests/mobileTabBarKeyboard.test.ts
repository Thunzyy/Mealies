import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as tabBarLayout from '../src/navigation/tabBarLayout';

interface TestProps { state?: { index: number; routes: { key: string; name: string; screen: string }[] }; navigation?: Record<string, never>; insets?: Record<string, number> }
interface TestNode { type: string; props: TestProps }
interface TestExports { default?: (props: TestProps) => TestNode | null }

test('returning from a form restores tabs even when keyboardDidHide is missing', () => {
  let keyboardScreen: string | null = null;
  let previousDeps = '';
  let cleanup: (() => void) | undefined;
  let pending: (() => void) | undefined;
  const listeners = new Map<string, () => void>();
  let tabBarHeight = 0;
  const exports: TestExports = {};
  const program = ts.transpileModule(readFileSync('src/components/MobileTabBar.tsx', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInNewContext(program, { exports, require: (name: string) => {
    if (name === 'react') return {
      useContext: () => (height: number) => { tabBarHeight = height; },
      useLayoutEffect: (effect: () => void) => effect(),
      useState: () => [keyboardScreen, (value: string | null) => { keyboardScreen = value; }],
      useEffect: (effect: () => (() => void), deps: string[]) => {
        const key = JSON.stringify(deps);
        if (key !== previousDeps) { cleanup?.(); previousDeps = key; pending = () => { cleanup = effect(); }; }
      },
    };
    if (name === 'react/jsx-runtime') return { jsx: (type: string, props: TestProps) => ({ type, props }), jsxs: (type: string, props: TestProps) => ({ type, props }) };
    if (name === 'react-native') return { Keyboard: { addListener: (event: string, callback: () => void) => {
      listeners.set(event, callback); return { remove: () => listeners.delete(event) };
    } }, View: 'View', Text: 'Text', Pressable: 'Pressable', Platform: { OS: 'android' } };
    if (name === '@react-navigation/native') return { getFocusedRouteNameFromRoute: (route: { screen: string }) => route.screen };
    if (name === '@react-navigation/bottom-tabs') return { BottomTabBarHeightCallbackContext: {} };
    if (name === '../navigation/tabBarLayout') return tabBarLayout;
    if (name === 'react-i18next') return { useTranslation: () => ({ t: (key: string) => key }) };
    if (name === '../theme') return { useTheme: () => ({ colors: {} }), useThemedStyles: () => ({}) };
    if (name === './GlassTabBar') return { default: 'GlassTabBar', tabChangeHaptic: () => {} };
    throw new Error(name);
  } });
  const render = (screen: string) => {
    const result = exports.default!({ state: { index: 0, routes: [{ key: 'recipes', name: 'Recipes', screen }] }, navigation: {}, insets: { bottom: 24, left: 0, right: 0 } });
    const effect = pending; pending = undefined; effect?.(); return result;
  };
  assert.ok(render('ShoppingListDetail'));
  assert.equal(tabBarHeight, tabBarLayout.TAB_BAR_HEIGHT + 24);
  listeners.get('keyboardDidShow')!();
  assert.equal(render('ShoppingListDetail'), null);
  assert.equal(tabBarHeight, 0);
  assert.ok(render('RecipesList'), 'navigation must restore tabs without waiting for keyboardDidHide');
  assert.ok(render('ShoppingListDetail'), 'a new visit must not inherit the stale keyboard state');
  listeners.get('keyboardDidShow')!();
  assert.equal(render('ShoppingListDetail'), null);
  listeners.get('keyboardDidHide')!();
  assert.ok(render('ShoppingListDetail'));
  // Recipe forms never show the tabs, before or after the keyboard.
  for (const form of ['RecipeEdit', 'AddRecipe']) {
    assert.equal(render(form), null, form);
    assert.equal(tabBarHeight, 0, form);
    listeners.get('keyboardDidShow')!();
    listeners.get('keyboardDidHide')!();
    assert.equal(render(form), null, form + ' after the keyboard closes');
  }
  assert.ok(render('RecipesList'));
  cleanup?.();
  assert.equal(listeners.size, 0);
});
