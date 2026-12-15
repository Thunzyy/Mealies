import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { z } from 'zod';
import * as schemas from '../src/lib/mealieSchemas';
import { shoppingMergeBlockKey, shoppingMutationGateFor } from '../src/lib/shoppingMerge';
import { AlertController } from '../src/lib/alertController';
import { actorFromUser, ShoppingAttributionError, type ShoppingActor } from '../src/lib/shoppingCollaboration';
import type { Recipe, RecipeIngredient } from '../src/types';
import type { ShoppingRequestScope } from '../src/lib/mealieApi';
import { ingredientsWithoutQuantities } from '../src/lib/shoppingRecipeIngredients';

type Addition = [listId: string, recipeIds: string[], quantity: number, actor?: ShoppingActor, scope?: ShoppingRequestScope, ingredients?: RecipeIngredient[], withoutQuantities?: boolean];
type Dialog = [title: string, message: string, buttons?: Array<{onPress: () => void | Promise<void>}>, options?: {onDismiss: () => void}];
interface AdditionContext {
  serverUrl: string;
  user: { id: string; username: string; fullName: string };
  actorFromUser: typeof actorFromUser;
  ShoppingAttributionError: typeof ShoppingAttributionError;
  shoppingRequestScope: ShoppingRequestScope;
  shoppingMergeBlockKey: typeof shoppingMergeBlockKey;
  shoppingMutationGateFor: typeof shoppingMutationGateFor;
  Error: typeof Error;
  recipe: {id: string; name: string}; shoppingScale: number; servings: number;
  addToListPhase: {current: null | 'sending'};
  api: {addRecipesToShoppingList: (...args: Addition) => Promise<void>};
  Alert: {alert: (...args: Dialog) => void};
  t: (key: string, values?: {recipe?: string; list?: string; count?: number; name?: string}) => string;
  setAddingToListId: (value: string | null) => void; setShowListPicker: (value: boolean) => void;
  closeListPicker: () => void;
  successHaptic: () => void;
  adding?: string | null; picker?: boolean; handle?: (list: {id: string; name: string}, ingredients?: RecipeIngredient[], withoutQuantities?: boolean) => Promise<void>;
}

const transpile = (source: string) => ts.transpileModule(source, {
  compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS},
}).outputText;

function additionHarness(controller?: AlertController) {
  const source = readFileSync('src/screens/RecipeDetailScreen.tsx', 'utf8');
  const start = source.indexOf('  const handleAddToList =');
  const end = source.indexOf('  const handleDelete =', start);
  assert.ok(start >= 0 && end > start, 'The actual shopping addition handler must be present');
  const alerts: Dialog[] = [];
  const calls: Addition[] = [];
  let release!: () => void;
  let fail!: (error: Error) => void;
  const gate = new Promise<void>((resolve, reject) => { release = resolve; fail = reject; });
  const context: AdditionContext = {
    serverUrl: 'https://synthetic-recipe-screen.example',
    user: { id: 'synthetic-author', username: 'author', fullName: 'Synthetic author' },
    actorFromUser, ShoppingAttributionError,
    shoppingRequestScope: { serverUrl: 'https://synthetic-recipe-screen.example', token: 'synthetic-token', isCurrent: () => true },
    shoppingMergeBlockKey, shoppingMutationGateFor, Error,
    recipe: {id: 'synthetic-recipe', name: 'Recette test'},
    shoppingScale: 0.5,
    servings: 2,
    addToListPhase: {current: null}, picker: true,
    api: {addRecipesToShoppingList: (...args: Addition) => { calls.push(args); return gate; }},
    Alert: {alert: (...args: Dialog) => { alerts.push(args); controller?.alert(...args); }},
    t: (key: string, values?: {recipe?: string; list?: string; count?: number; name?: string}) => key + JSON.stringify(values ?? {}),
    setAddingToListId: (value: string | null) => { context.adding = value; },
    setShowListPicker: (value: boolean) => { context.picker = value; },
    closeListPicker: () => { context.picker = false; },
    successHaptic: () => undefined,
  };
  // Execute the screen's real handler with a synthetic API. Never mount the
  // production app or perform any HTTP request to verify a write safeguard.
  vm.runInNewContext(transpile(source.slice(start, end) + '\nglobalThis.handle = handleAddToList;'), context);
  return {context, handle: (list: {id: string; name: string}, ingredients?: RecipeIngredient[], withoutQuantities?: boolean) => { assert.ok(context.handle); return context.handle(list, ingredients, withoutQuantities); }, alerts, calls, release, fail, list: {id: 'synthetic-list', name: 'Liste test'}};
}

interface PayloadContext {
  ingredientsWithoutQuantities: typeof ingredientsWithoutQuantities;
  schemas: typeof schemas;
  api?: {addRecipesToShoppingList: (id: string, recipes: string[], quantity?: number, actor?: ShoppingActor, scope?: ShoppingRequestScope, ingredients?: RecipeIngredient[], withoutQuantities?: boolean) => Promise<void>};
  request: (schema: z.ZodType, url: string, options: {body: string}) => Promise<void>;
}

function payloadHarness() {
  const source = readFileSync('src/lib/mealieApi.ts', 'utf8');
  const start = source.indexOf('  addRecipesToShoppingList:');
  const end = source.indexOf('\n  },', start) + 5;
  assert.ok(start >= 0 && end > start, 'The actual shopping API method must be present');
  const payloads: Array<Array<{recipeId: string; recipeIncrementQuantity: number; recipeIngredients?: RecipeIngredient[]}>> = [];
  const context: PayloadContext = {
    ingredientsWithoutQuantities,
    schemas,
    request: (_schema, _url, options) => { payloads.push(JSON.parse(options.body)); return Promise.resolve(); },
  };
  vm.runInNewContext(transpile(`const api = {${source.slice(start, end)}}; globalThis.api = api;`), context);
  assert.ok(context.api);
  return {api: context.api, payloads};
}

for (const withoutQuantities of [false, true]) {
  test(`explicit shopping add submits directly once, without a confirmation (withoutQuantities=${withoutQuantities})`, async () => {
    const h = additionHarness();
    const selected: RecipeIngredient[] = [{ quantity: 250, food: { name: 'Farine' } }];
    const sending = h.handle(h.list, selected, withoutQuantities);
    assert.equal(h.alerts.length, 0, 'No confirmation or success notice before the response');
    assert.equal(h.calls.length, 1, 'The button sends immediately');
    await h.handle(h.list, selected, !withoutQuantities);
    assert.equal(h.calls.length, 1, 'Both modes share the in-flight guard');
    assert.equal(h.calls[0][2], 0.5);
    assert.deepEqual(h.calls[0][3], { id: 'synthetic-author', name: 'Synthetic author' });
    assert.deepEqual(h.calls[0][5], selected);
    assert.equal(h.calls[0][6], withoutQuantities);
    assert.equal(h.context.addToListPhase.current, 'sending');
    assert.equal(h.context.adding, h.list.id);
    h.release(); await sending;
    assert.equal(h.context.addToListPhase.current, null);
    assert.equal(h.context.adding, null);
    assert.equal(h.context.picker, false);
    assert.match(h.alerts[0][0], /addedTitle/);
  });
}

test('empty selection and invalid multiplier cannot submit or open a confirmation', async () => {
  const h = additionHarness();
  await h.handle(h.list, []);
  for (const scale of [0, -1, NaN, Infinity]) {
    h.context.shoppingScale = scale;
    await h.handle(h.list);
  }
  assert.equal(h.calls.length, 0);
  assert.equal(h.alerts.length, 0);
  assert.equal(h.context.addToListPhase.current, null);
});

test('failed direct add keeps the picker and selected ingredients without an automatic retry', async () => {
  const h = additionHarness();
  const selected: RecipeIngredient[] = [{ quantity: 3, food: { name: 'Citron' } }];
  const sending = h.handle(h.list, selected, true);
  h.fail(new Error('Synthetic failure')); await sending;
  assert.equal(h.calls.length, 1);
  assert.deepEqual(h.calls[0][5], selected);
  assert.equal(h.context.picker, true);
  assert.equal(h.context.addToListPhase.current, null);
  assert.equal(h.context.adding, null);
  assert.equal(h.alerts.length, 1);
  assert.equal(h.alerts[0][1], 'Synthetic failure');
});

test('direct add preserves its success notice after the picker host closes', async () => {
  const controller = new AlertController();
  const closePicker = controller.registerHost('shopping-picker');
  const h = additionHarness(controller);
  const sending = h.handle(h.list);
  assert.equal(controller.getSnapshot().alert, null);
  h.release(); await sending;
  const notice = controller.getSnapshot().alert;
  assert.ok(notice);
  assert.match(notice.message ?? '', /Liste test/);
  closePicker();
  assert.equal(controller.getSnapshot().alert?.id, notice.id);
  controller.choose(notice.id, 0);
  assert.equal(controller.getSnapshot().alert, null);
});

test('recipe details cannot add ingredients while this list has an in-flight merge', async () => {
  const h = additionHarness();
  let release = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  const merge = shoppingMutationGateFor(shoppingMergeBlockKey(h.context.serverUrl, h.list.id)).run(() => pending);
  try {
    await h.handle(h.list);
    assert.equal(h.calls.length, 0, 'The direct action must still acquire the shared list guard');
    assert.equal(h.context.addToListPhase.current, null);
    assert.match(h.alerts[0][1], /déjà en cours/);
  } finally {
    release(); await merge;
  }
});

type DeleteListAction = (id: string) => Promise<void>;
interface DeleteListContext {
  listsRef: { current: Array<{ id: string }> };
  serverUrl: string;
  scope: string;
  requestScope: { isCurrent: () => boolean };
  currentScope: { current: string };
  shoppingMergeBlockKey: typeof shoppingMergeBlockKey;
  shoppingMutationGateFor: typeof shoppingMutationGateFor;
  api: { deleteShoppingList: DeleteListAction };
  useCallback: (callback: DeleteListAction, dependencies: string[]) => DeleteListAction;
  setLists: (update: (lists: Array<{ id: string }>) => Array<{ id: string }>) => void;
  handle?: DeleteListAction;
}

test('returning to the lists index cannot delete a list while its merge is in flight', async () => {
  const source = readFileSync('src/hooks/useShoppingLists.ts', 'utf8');
  const start = source.indexOf('  const deleteList =');
  const end = source.indexOf('\n  return { lists,', start);
  assert.ok(start >= 0 && end > start);
  let deletes = 0;
  let lists = [{ id: 'synthetic-list' }];
  const context: DeleteListContext = {
    listsRef: { current: lists },
    serverUrl: 'https://synthetic-lists-index.example', shoppingMergeBlockKey, shoppingMutationGateFor,
    scope: 'synthetic-scope', currentScope: { current: 'synthetic-scope' },
    requestScope: { isCurrent: () => true },
    api: { deleteShoppingList: async () => { deletes++; } },
    useCallback: callback => callback,
    setLists: update => { lists = update(lists); },
  };
  vm.runInNewContext(transpile(source.slice(start, end) + '\nglobalThis.handle = deleteList;'), context);
  assert.ok(context.handle);
  let release = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  const merge = shoppingMutationGateFor(shoppingMergeBlockKey(context.serverUrl, 'synthetic-list')).run(() => pending);
  try {
    await assert.rejects(context.handle('synthetic-list'), /déjà en cours/);
    assert.equal(deletes, 0);
    assert.equal(lists.length, 1);
  } finally {
    release();
    await merge;
  }
  await context.handle('synthetic-list');
  assert.equal(deletes, 1);
  assert.equal(lists.length, 0);
});

test('shopping API sends fractional quantities and retains the default quantity for other callers', async () => {
  const h = payloadHarness();
  await h.api.addRecipesToShoppingList('synthetic-list', ['synthetic-recipe'], 0.5);
  await h.api.addRecipesToShoppingList('synthetic-list', ['synthetic-recipe']);
  assert.equal(h.payloads[0][0].recipeIncrementQuantity, 0.5);
  assert.equal(h.payloads[1][0].recipeIncrementQuantity, 1);
});

test('shopping API rejects zero, negative and non-finite quantities before any request', () => {
  const h = payloadHarness();
  for (const value of [0, -1, NaN, Infinity]) {
    assert.throws(() => h.api.addRecipesToShoppingList('synthetic-list', ['synthetic-recipe'], value));
  }
  assert.equal(h.payloads.length, 0);
});


test('shopping subset payload preserves ingredient identities and base amounts; empty subset is rejected', async () => {
  const h = payloadHarness();
  const ingredients: RecipeIngredient[] = [{ quantity: 2, referenceId: 'ref-lemon', food: { id: 'food-lemon', name: 'citron' }, note: 'bio' }];
  await h.api!.addRecipesToShoppingList('list-subset', ['recipe-subset'], 0.5, undefined, undefined, ingredients);
  assert.deepEqual(h.payloads[0][0].recipeIngredients, ingredients);
  assert.equal(h.payloads[0][0].recipeIncrementQuantity, 0.5);
  assert.throws(() => h.api!.addRecipesToShoppingList('list-subset', ['recipe-subset'], 1, undefined, undefined, []));
  assert.equal(h.payloads.length, 1);
});

test('quantity-free subset clears structured units and cached display, preserving notes, food identity and source recipe', async () => {
  const h = payloadHarness();
  const ingredients: RecipeIngredient[] = [
    { quantity: 250, referenceId: 'ref', food: { id: 'flour', name: 'Farine' }, unit: { id: 'grams', name: 'g' }, note: 'tamisée', display: '250 g Farine' },
    { note: '2 pincées de sel, selon votre goût', originalText: '2 pincées de sel, selon votre goût' },
  ];
  const original = structuredClone(ingredients);
  await h.api.addRecipesToShoppingList('list', ['recipe'], 0.5, undefined, undefined, ingredients, true);
  const sent = h.payloads[0][0].recipeIngredients!;
  assert.equal(sent[0].quantity, 0); assert.equal(sent[0].unit, undefined); assert.equal(sent[0].display, '');
  assert.equal(sent[0].food?.id, 'flour'); assert.equal(sent[0].referenceId, 'ref'); assert.equal(sent[0].note, 'tamisée');
  assert.equal(sent[1].note, original[1].note, 'Freeform content must not be guessed or truncated');
  assert.deepEqual(ingredients, original);
});

test('nested recipe amounts are also removed without rewriting recipe content', () => {
  const nested: Recipe = { id: 'nested', name: 'Sauce', slug: 'sauce', userId: 'u', groupId: 'g',
    tags: [], recipeCategory: [], tools: [], recipeIngredient: [{ quantity: 25, food: { name: 'Beurre' }, unit: { name: 'g' } }],
    recipeInstructions: [], notes: [], assets: [] };
  const source: RecipeIngredient[] = [{ quantity: 3, referencedRecipe: nested }];
  const copy = ingredientsWithoutQuantities(source);
  assert.equal(copy[0].referencedRecipe?.recipeIngredient[0].quantity, 0);
  assert.equal(copy[0].referencedRecipe?.recipeIngredient[0].unit, undefined);
  assert.equal(nested.recipeIngredient[0].quantity, 25);
  assert.equal(source[0].quantity, 3);
});
