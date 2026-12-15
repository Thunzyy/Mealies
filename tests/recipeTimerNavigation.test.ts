import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { AlertController, type AppAlertButton, type AppAlertOptions } from '../src/lib/alertController';

type Action = { type: string };
type Guard = (event: { data: { action: Action } }) => void;

interface NavigationContext {
  Error: typeof Error;
  recipeDeleted: { current: boolean };
  abandonTimer: { current: boolean };
  timerNeedsAttention: boolean;
  returnTab: undefined;
  slug: string;
  name: string;
  recipe: { id: string };
  api: { deleteRecipe: (slug: string) => Promise<void> };
  navigation: { getParent: () => undefined; dispatch: (action: Action) => void; goBack: () => void };
  Alert: { alert: (title: string, message?: string, buttons?: AppAlertButton[], options?: AppAlertOptions) => void };
  t: (key: string) => string;
  guard?: Guard;
  handleDelete?: () => void;
}

function harness(rejectDelete = false) {
  const source = ts.createSourceFile('RecipeDetailScreen.tsx', readFileSync('src/screens/RecipeDetailScreen.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let guardExpression: ts.Expression | undefined;
  let deleteExpression: ts.Expression | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'usePreventRemove') guardExpression = node.arguments[1];
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === 'handleDelete') deleteExpression = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(guardExpression && deleteExpression, 'Execute the screen handlers, not a copied implementation');

  const controller = new AlertController();
  const dispatched: Action[] = [];
  const deletions: string[] = [];
  let backCount = 0;
  const recipeDeleted = { current: false };
  const backAction = { type: 'GO_BACK' };
  let settle!: () => void;
  const deletion = new Promise<void>((resolve, reject) => {
    settle = () => rejectDelete ? reject(new Error('Synthetic deletion failure')) : resolve();
  });
  const context: NavigationContext = {
    Error, recipeDeleted, abandonTimer: { current: false }, timerNeedsAttention: true, returnTab: undefined, slug: 'synthetic-recipe', name: 'Synthetic recipe', recipe: { id: 'synthetic-id' },
    api: { deleteRecipe: slug => { deletions.push(slug); return deletion; } },
    navigation: {
      getParent: () => undefined,
      dispatch: action => { dispatched.push(action); },
      goBack: () => { backCount++; context.guard!({ data: { action: backAction } }); },
    },
    Alert: { alert: (...args) => { controller.alert(...args); } },
    t: key => key,
  };
  // Only local mocks are in scope. The app, network clients and production
  // credentials are never imported to test these destructive-action guards.
  vm.runInNewContext(ts.transpileModule(
    `globalThis.guard = ${guardExpression.getText(source)}; globalThis.handleDelete = ${deleteExpression.getText(source)};`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
  ).outputText, context);
  assert.ok(context.guard && context.handleDelete);
  return { controller, context, dispatched, deletions, recipeDeleted, backAction, settle, backCount: () => backCount };
}

test('leaving with a live timer requires explicit consent; cancel and Back preserve the recipe', () => {
  const h = harness();
  const action = { type: 'POP' };
  h.context.guard!({ data: { action } });
  const first = h.controller.getSnapshot().alert!;
  assert.equal(first.title, 'recipeDetail.leaveTimerTitle');
  h.controller.choose(first.id, 0);
  assert.equal(h.dispatched.length, 0);
  h.context.guard!({ data: { action } });
  h.controller.dismiss(h.controller.getSnapshot().alert!.id);
  assert.equal(h.dispatched.length, 0);
  assert.equal(h.deletions.length, 0);
  h.context.guard!({ data: { action } });
  const confirmed = h.controller.getSnapshot().alert!;
  h.controller.choose(confirmed.id, 1);
  h.controller.choose(confirmed.id, 1);
  assert.deepEqual(h.dispatched, [action]);
  assert.equal(h.deletions.length, 0);
});

test('canceling recipe deletion does not delete or bypass the timer navigation guard', () => {
  const h = harness();
  h.context.handleDelete!();
  h.controller.choose(h.controller.getSnapshot().alert!.id, 0);
  assert.equal(h.deletions.length, 0);
  assert.equal(h.recipeDeleted.current, false);
  assert.equal(h.backCount(), 0);
  h.context.guard!({ data: { action: h.backAction } });
  assert.equal(h.controller.getSnapshot().alert?.title, 'recipeDetail.leaveTimerTitle');
});

test('successful deletion leaves the removed recipe without a second cancelable timer prompt', async () => {
  const h = harness();
  h.context.handleDelete!();
  const confirmation = h.controller.getSnapshot().alert!;
  h.controller.choose(confirmation.id, 1);
  h.controller.choose(confirmation.id, 1);
  assert.deepEqual(h.deletions, ['synthetic-recipe']);
  assert.equal(h.recipeDeleted.current, false, 'An in-flight deletion must not bypass the guard');
  assert.equal(h.backCount(), 0);
  h.settle();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.recipeDeleted.current, true);
  assert.equal(h.backCount(), 1);
  assert.deepEqual(h.dispatched, [h.backAction]);
  assert.equal(h.controller.getSnapshot().alert, null);
});

test('failed deletion keeps the recipe and its timer protected, and exposes the error', async () => {
  const h = harness(true);
  h.context.handleDelete!();
  h.controller.choose(h.controller.getSnapshot().alert!.id, 1);
  h.settle();
  await new Promise(resolve => setImmediate(resolve));
  const error = h.controller.getSnapshot().alert!;
  assert.equal(error.title, 'common.error');
  assert.equal(error.message, 'Synthetic deletion failure');
  assert.equal(h.recipeDeleted.current, false);
  assert.equal(h.backCount(), 0);
  assert.equal(h.dispatched.length, 0);
  h.controller.choose(error.id, 0);
  h.context.guard!({ data: { action: h.backAction } });
  assert.equal(h.controller.getSnapshot().alert?.title, 'recipeDetail.leaveTimerTitle');
});
