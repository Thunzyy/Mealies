import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import type { NavigationAction } from '@react-navigation/native';

interface Button { text: string; style?: string; onPress?: () => void }
interface Removal { data: { action: NavigationAction } }
const source = readFileSync('src/screens/RecipeDetailScreen.tsx', 'utf8');
const start = source.indexOf('  usePreventRemove(timerNeedsAttention');
const end = source.indexOf('  const openCooking', start);
assert.ok(start >= 0 && end > start);
const program = ts.transpileModule(source.slice(start, end), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
function harness(returnTab?: 'MealPlan' | 'Cookbooks', timerNeedsAttention = false, deleted = false) {
  const actions: NavigationAction[] = []; const tabs: string[] = []; const notices: Button[][] = [];
  let remove: ((event: Removal) => void) | undefined; let enabled = false;
  const abandonTimer = { current: false };
  vm.runInNewContext(program, {
    timerNeedsAttention, returnTab, recipeDeleted: { current: deleted }, abandonTimer,
    navigation: { dispatch: (action: NavigationAction) => actions.push(action), getParent: () => ({ navigate: (tab: string) => tabs.push(tab) }) },
    t: (key: string) => key,
    Alert: { alert: (_title: string, _message: string, buttons: Button[]) => notices.push(buttons) },
    usePreventRemove: (value: boolean, callback: (event: Removal) => void) => { enabled = value; remove = callback; },
  });
  return { actions, tabs, notices, enabled, abandonTimer, remove: (action: NavigationAction) => { assert.ok(remove); remove({ data: { action } }); } };
}

for (const origin of ['MealPlan', 'Cookbooks'] as const) test(`back returns to the open ${origin} tab`, () => {
  for (const type of ['GO_BACK', 'POP']) {
    const h = harness(origin); const action = { type };
    assert.equal(h.enabled, true); h.remove(action);
    assert.equal(h.actions.length, 1); assert.equal(h.actions[0], action);
    assert.deepEqual(h.tabs, [origin]); assert.equal(h.notices.length, 0);
  }
});

test('active timer cancellation stays on the recipe; only confirmed leaving returns to planning', () => {
  const h = harness('MealPlan', true); const action = { type: 'GO_BACK' };
  h.remove(action);
  h.notices[0][0].onPress?.();
  assert.equal(h.actions.length, 0); assert.equal(h.tabs.length, 0);
  assert.equal(h.abandonTimer.current, false, 'Cancelling keeps the timer and its alarm');
  h.notices[0][1].onPress?.();
  assert.equal(h.actions[0], action); assert.deepEqual(h.tabs, ['MealPlan']);
  assert.equal(h.abandonTimer.current, true, 'Confirmed leaving drops the timer and its alarm');
});

test('ordinary recipe navigation and unrelated removal actions do not redirect to planning', () => {
  assert.equal(harness().enabled, false);
  const ordinary = harness(undefined, true); ordinary.remove({ type: 'GO_BACK' }); ordinary.notices[0][1].onPress?.();
  assert.equal(ordinary.actions.length, 1); assert.equal(ordinary.tabs.length, 0);
  const replaced = harness('MealPlan'); replaced.remove({ type: 'REPLACE' }); assert.equal(replaced.tabs.length, 0);
  const deleted = harness('MealPlan', true, true); deleted.remove({ type: 'GO_BACK' });
  assert.equal(deleted.notices.length, 0); assert.deepEqual(deleted.tabs, ['MealPlan']);
});
