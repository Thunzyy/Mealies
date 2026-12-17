import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { ShoppingAttributionError, buildShoppingAssignmentMutation, canReadShoppingChoice, isShoppingItemAssignable, readShoppingCollaboration, type ShoppingCheckedOptions } from '../src/lib/shoppingCollaboration';
import { emptyShoppingSelection, shoppingSelectionReducer } from '../src/lib/shoppingSelection';
import type { ShoppingListItem } from '../src/types';
import { splitLeadingQuantity } from '../src/lib/shoppingPresentation';
import { shoppingProductUsageKey } from '../src/lib/shoppingProductUsage';

interface CallbackContext { t: (key: string) => string; Alert: { alert: () => void } }

function directSelection() {
  interface SelectionRef { current: object | null }
  const activeSelection: SelectionRef = { current: null };
  const scope = {};
  let state = emptyShoppingSelection();
  const writes: Array<{ item: ShoppingListItem; options: ShoppingCheckedOptions }> = [];
  const context = {
    mutationBusy: false, batchInProgress: { current: false }, shoppingMode: true,
    focused: true, navigation: { isFocused: () => context.focused }, screenFocused: () => context.focused, mounted: { current: true },
    listId: 'list', selectionScope: {}, activeSelection, selectionEpoch: { current: 0 },
    modeScope: scope, latestModeScope: { current: scope }, modeEpoch: { current: 0 },
    availableItems: [freeItem('one'), freeItem('two')],
    get selecting() { return state.active && activeSelection.current === context.selectionScope; },
    dispatchSelection: (action: Parameters<typeof shoppingSelectionReducer>[1]) => { state = shoppingSelectionReducer(state, action); },
    edits: [] as string[], editQuantity: (item: ShoppingListItem) => { context.edits.push(item.id); },
    toggleItem: async (item: ShoppingListItem, options: ShoppingCheckedOptions) => { writes.push({ item, options }); },
    isShoppingItemAssignable, canReadShoppingChoice, readShoppingCollaboration, explainError: () => 'Synthetic failure',
    useCallback: <T,>(fn: T) => fn,
    Alert: { alert: () => assert.fail('Unexpected error') }, t: (key: string) => key,
  };
  const handlers = callbacks('src/screens/ShoppingListDetailScreen.tsx', ['pressItem', 'beginSelection', 'clearSelection'], context);
  return { context, handlers, writes, selected: () => [...state.selectedIds] };
}

const freeItem = (id: string): ShoppingListItem => ({ id, shoppingListId: 'list', position: 0, note: id, checked: false, extras: {} });

test('Assign opens an empty local selection and row taps never collect items until it is cancelled', () => {
  const h = directSelection();
  h.handlers.beginSelection();
  assert.equal(h.context.selecting, true); assert.deepEqual(h.selected(), []); assert.equal(h.writes.length, 0);
  h.handlers.pressItem(freeItem('one')); h.handlers.pressItem(freeItem('two'));
  assert.deepEqual(h.selected(), ['one', 'two']); assert.equal(h.writes.length, 0);
  h.handlers.pressItem(freeItem('one')); h.handlers.pressItem(freeItem('two'));
  assert.deepEqual(h.selected(), []); assert.equal(h.context.selecting, true);
  h.handlers.pressItem(freeItem('one'));
  assert.deepEqual(h.selected(), ['one']); assert.equal(h.writes.length, 0);
  h.handlers.clearSelection();
  assert.equal(h.context.selecting, false);
  h.handlers.pressItem(freeItem('one'));
  assert.equal(h.writes.length, 1); assert.equal(h.writes[0].options.requireAssignment, false);
});

test('basic course mode collects unassigned articles without assigning them and still guards existing owners', () => {
  const h = directSelection();
  h.handlers.pressItem(freeItem('one'));
  assert.equal(h.writes.length, 1); assert.equal(h.writes[0].options.requireAssignment, false);
  assert.deepEqual(h.selected(), []);
  const assigned = buildShoppingAssignmentMutation(freeItem('one'), { id: 'other', name: 'Other' });
  h.handlers.pressItem(assigned);
  assert.equal(h.writes.length, 2); assert.equal(h.writes[1].options.requireAssignment, true);
  assert.equal(h.writes[1].options.isCurrent?.(), true);
  h.context.modeEpoch.current++;
  assert.equal(h.writes[1].options.isCurrent?.(), false);
  h.context.shoppingMode = false; h.handlers.pressItem(freeItem('two'));
  assert.equal(h.writes.length, 2); assert.deepEqual(h.context.edits, ['two']);
});

test('Assign selects assigned rows too, for a direct reassignment, and never puts them in the cart', () => {
  const h = directSelection();
  h.handlers.beginSelection();
  h.handlers.pressItem(freeItem('one'));
  h.handlers.pressItem(buildShoppingAssignmentMutation(freeItem('two'), { id: 'other', name: 'Other' }));
  h.handlers.pressItem({ ...freeItem('three'), checked: true });
  assert.deepEqual(h.selected(), ['one', 'two']); assert.equal(h.writes.length, 0);
});

test('opening assignment invalidates a pending cart intent and repeated Assign taps preserve selection', () => {
  const h = directSelection();
  h.handlers.pressItem(freeItem('one'));
  assert.equal(h.writes[0].options.isCurrent?.(), true);
  h.handlers.beginSelection();
  assert.equal(h.writes[0].options.isCurrent?.(), false);
  h.handlers.pressItem(freeItem('two')); h.handlers.beginSelection();
  assert.deepEqual(h.selected(), ['two']); assert.equal(h.writes.length, 1);
});

test('Assign cannot start outside course mode, without free items, while busy or after leaving the screen', () => {
  for (const state of ['normal', 'empty', 'busy', 'blur']) {
    const h = directSelection();
    if (state === 'normal') h.context.shoppingMode = false;
    if (state === 'empty') h.context.availableItems = [];
    if (state === 'busy') h.context.mutationBusy = true;
    if (state === 'blur') h.context.focused = false;
    h.handlers.beginSelection();
    assert.equal(h.context.selecting, false); assert.equal(h.writes.length, 0);
  }
});

/** Execute the screen's real callbacks with synthetic state and no native runtime. */
function callbacks(path: string, names: string[], context: CallbackContext) {
  const source = readFileSync(path, 'utf8');
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const declarations = new Map<string, string>();
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && names.includes(node.name.text)) {
      declarations.set(node.name.text, `const ${node.getText(file)};`);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  assert.equal(declarations.size, names.length);
  const program = [...declarations.values()].join('\n') + `\nglobalThis.handlers = { ${names.join(', ')} };`;
  const entrypoints: Record<string, (...args: unknown[]) => Promise<void> | void> = {};
  const sandbox = Object.assign(context, { handlers: entrypoints });
  vm.runInNewContext(ts.transpileModule(program, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, sandbox);
  return sandbox.handlers;
}

test('creating a shopping list dispatches once before a render and clears the gate afterward', async () => {
  let resolve: () => void = () => {};
  let writes = 0;
  let closed = 0;
  const context = {
    newName: '  Synthetic list  ', createInFlight: { current: false },
    setCreating: () => {}, setNewName: () => {}, setShowCreate: () => { closed++; },
    createList: async (name: string) => { writes++; assert.equal(name, 'Synthetic list'); await new Promise<void>(done => { resolve = done; }); },
    Alert: { alert: () => assert.fail('Unexpected error') }, t: (key: string) => key,
  };
  const h = callbacks('src/screens/ShoppingListsScreen.tsx', ['handleCreate'], context);
  const first = h.handleCreate();
  await h.handleCreate();
  assert.equal(writes, 1);
  assert.equal(closed, 0);
  resolve(); await first;
  assert.equal(closed, 1);
  assert.equal(context.createInFlight.current, false);
});

interface ItemDialogState { intent: { current: { listId: string } | null }; scope: { listId: string } | null }

function itemDialog() {
  const scope = { listId: 'synthetic' };
  const writes: Array<{ note: string; quantity?: number }> = [];
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  let errors = 0;
  const dialogState: ItemDialogState = { intent: { current: null }, scope: null };
  const context = {
    modeScope: scope, latestModeScope: { current: scope }, addItemIntent: dialogState.intent,
    mounted: { current: true }, focused: true, navigation: { isFocused: () => context.focused }, screenFocused: () => context.focused,
    list: {}, selecting: false, mutationBusy: false, adding: false, addInFlight: { current: false },
    get dialogScope() { return dialogState.scope; },
    setAdding: (value: boolean) => { context.adding = value; }, setAddItemScope: (value: typeof scope | null) => { dialogState.scope = value; },
    addItem: (note: string, quantity?: number) => {
      writes.push({ note, quantity }); return new Promise<void>((done, fail) => { resolve = done; reject = fail; });
    },
    ShoppingAttributionError, successHaptic: () => undefined, explainError: () => 'Synthetic failure',
    Keyboard: { dismiss: () => {} }, Alert: { alert: () => { errors++; } }, t: (key: string) => key,
  };
  const handlers = callbacks('src/screens/ShoppingListDetailScreen.tsx', ['addArticle', 'openAddItem', 'closeAddItem'], context);
  return { context, handlers, writes, resolve: () => resolve(), reject: (error: Error) => reject(error), errors: () => errors };
}

test('opening and cancelling the add sheet never writes', async () => {
  const h = itemDialog();
  h.handlers.openAddItem();
  assert.equal(h.context.dialogScope, h.context.modeScope);
  h.handlers.closeAddItem();
  assert.equal(h.context.dialogScope, null);
  assert.equal(await h.handlers.addArticle('Synthetic item'), false, 'A closed sheet cannot add');
  assert.equal(h.writes.length, 0);
});

test('an article is trimmed, keeps its optional quantity, locks duplicate taps and reports success to the sheet', async () => {
  const h = itemDialog(); h.handlers.openAddItem();
  const pending = h.handlers.addArticle('  Synthetic item  ', 2.5);
  assert.equal(await h.handlers.addArticle('Synthetic item'), false);
  h.handlers.closeAddItem();
  assert.equal(h.context.dialogScope, h.context.modeScope, 'No close while Mealie is writing');
  assert.deepEqual(h.writes, [{ note: 'Synthetic item', quantity: 2.5 }]);
  h.resolve();
  assert.equal(await pending, true);
  assert.equal(h.context.adding, false);
});

test('selection preserves the query, waits for Add and closes only after a confirmed write', async () => {
  const h = itemDialog();
  h.handlers.openAddItem();
  type Row = { key: string; name: string };
  let selection: Row | null = null;
  let field = '2 ap';
  let limit = 60;
  const context = {
    Keyboard: h.context.Keyboard, t: h.context.t, Alert: h.context.Alert, busy: false, pendingRef: { current: false }, setPending: () => {},
    get selected() { return selection; }, get typed() { return splitLeadingQuantity(field); },
    setSelected: (row: Row | null) => { selection = row; },
    setField: (text: string) => { field = text; }, setLimit: (value: number) => { limit = value; },
    onAdd: h.handlers.addArticle, onClose: h.handlers.closeAddItem,
  };
  const render = () => callbacks('src/components/ShoppingAddSheet.tsx', ['PAGE', 'name', 'pickItem', 'changeField', 'addArticle'], { ...context });
  const apple = { key: 'apple', name: 'Apple' };
  const sheet = render();
  sheet.pickItem({ key: 'apricot', name: 'Apricot' });
  sheet.pickItem(apple);
  assert.equal(selection, apple);
  assert.equal(field, '2 ap');
  assert.equal(limit, 60);
  assert.equal(h.writes.length, 0);
  sheet.changeField('2 app');
  assert.equal(selection, null);
  sheet.pickItem(apple);
  const chosen = render();
  const first = chosen.addArticle();
  await chosen.addArticle();
  assert.deepEqual(h.writes, [{ note: 'Apple', quantity: 2 }]);
  assert.equal(h.context.dialogScope, h.context.modeScope);
  h.reject(new Error('Offline'));
  await first;
  assert.equal(selection, apple);
  assert.equal(h.context.dialogScope, h.context.modeScope);
  const retry = chosen.addArticle();
  h.resolve();
  await retry;
  assert.equal(h.context.dialogScope, null);
});

test('a network failure reports it and is not shown as added; an attribution failure is', async () => {
  const h = itemDialog(); h.handlers.openAddItem();
  const failed = h.handlers.addArticle('Synthetic item');
  h.reject(new Error('Synthetic offline'));
  assert.equal(await failed, false); assert.equal(h.errors(), 1);
  const attributed = h.handlers.addArticle('Synthetic item');
  h.reject(new ShoppingAttributionError(0));
  assert.equal(await attributed, true, 'The article is in Mealie; only who added it was not recorded');
  assert.equal(h.errors(), 2);
});

test('stale article callbacks cannot write to another list or report on a left screen', async () => {
  const h = itemDialog(); h.handlers.openAddItem();
  h.context.latestModeScope.current = { listId: 'other' };
  assert.equal(await h.handlers.addArticle('Synthetic item'), false); assert.equal(h.writes.length, 0);
  h.context.latestModeScope.current = h.context.modeScope;
  const pending = h.handlers.addArticle('Synthetic item');
  h.context.focused = false;
  h.reject(new Error('late')); assert.equal(await pending, false);
  assert.equal(h.errors(), 0);
});

test('article usage is recorded after a confirmed write, never after API rejection; local storage failure cannot fail the addition', async () => {
  let confirmed = false;
  let stored = 0;
  const context = {
    t: (key: string) => key, Alert: { alert: () => {} },
    useCallback: <T,>(fn: T) => fn, runMutation: (operation: () => Promise<void>) => operation(),
    user: { id: 'synthetic-user' }, serverUrl: 'https://synthetic.invalid', listId: 'synthetic-list', scope: 'scope', activeScope: { current: 'scope' }, requestScope: {},
    transport: { readList: async () => ({ listItems: [] }) }, refresh: async () => {}, setList: () => {},
    api: { addShoppingItem: async () => {
      if (!confirmed) throw new Error('Synthetic failed request');
      return { createdItems: [], updatedItems: [] };
    } },
    shoppingProductUsageKey,
    shoppingProductHistory: { record: async (key: string, name: string) => {
      assert.equal(key, shoppingProductUsageKey(context.serverUrl, context.user.id));
      assert.equal(name, 'Synthetic article'); stored++;
      throw new Error('Synthetic storage failure');
    } },
    recordShoppingAdditions: async () => {}, actorFromUser: () => ({}), ShoppingAttributionError,
  };
  const handler = callbacks('src/hooks/useShoppingLists.ts', ['addItem'], context);
  await assert.rejects(async () => { await handler.addItem('Synthetic article'); }, /failed request/);
  assert.equal(stored, 0);
  confirmed = true; await handler.addItem('Synthetic article'); assert.equal(stored, 1);
});


function assignmentDialog() {
  type TestItem = { id: string; checked: boolean };
  type Intent = { items: TestItem[]; scope: object; batch: boolean; mode: number; epoch: number };
  interface IntentRef { current: Intent | null }
  interface EditorState { assignmentEditor: Intent | null }
  const scope = {};
  const selectionScope = {};
  let focused = true;
  let writes = 0;
  let resolve: (result: { completedIds: string[]; remainingIds: string[]; error: Error | null }) => void = () => {};
  let guard: () => boolean = () => false;
  const assignmentIntent: IntentRef = { current: null };
  const editorState: EditorState = { assignmentEditor: null };
  const context = {
    shoppingMode: true, mutationBusy: false, batchInProgress: { current: false }, user: { id: 'self' },
    navigation: { isFocused: () => focused }, screenFocused: () => focused, modeScope: scope, latestModeScope: { current: scope },
    activeMode: { current: scope }, modeEpoch: { current: 1 }, selectionEpoch: { current: 1 },
    activeSelection: { current: selectionScope }, latestSelectionScope: { current: selectionScope },
    assignmentIntent, ...editorState,
    mounted: { current: true }, listId: 'list', currentItems: { current: [] },
    canReadShoppingChoice: () => true, clearSelection: () => {}, dispatchSelection: () => {},
    setAssignmentEditor: (value: Intent | null) => { context.assignmentEditor = value; },
    setClaimingBatch: () => {},
    assignItems: async (_items: TestItem[], _id: string | null, isCurrent: () => boolean) => {
      writes++; guard = isCurrent;
      return new Promise<{ completedIds: string[]; remainingIds: string[]; error: Error | null }>(done => { resolve = done; });
    },
    explainError: () => 'Synthetic failure',
    Alert: { alert: () => {} }, t: (key: string) => key,
  };
  const handlers = callbacks('src/screens/ShoppingListDetailScreen.tsx', ['openAssignment', 'closeAssignment', 'submitAssignment'], context);
  return { context, handlers, writes: () => writes, guard: () => guard(), blur: () => { focused = false; },
    finish: () => resolve({ completedIds: ['one'], remainingIds: [], error: null }) };
}

test('assignment opens and cancels locally, and a cancelled submit cannot write', async () => {
  const h = assignmentDialog();
  h.handlers.openAssignment([{ id: 'one', checked: false }]);
  assert.ok(h.context.assignmentEditor); assert.equal(h.writes(), 0);
  h.handlers.closeAssignment();
  assert.equal(h.context.assignmentEditor, null);
  await h.handlers.submitAssignment('other'); assert.equal(h.writes(), 0);
});

test('assignment submission locks before render and does not close while saving', async () => {
  const h = assignmentDialog(); h.handlers.openAssignment([{ id: 'one', checked: false }]);
  const pending = h.handlers.submitAssignment('other');
  await h.handlers.submitAssignment('self'); h.handlers.closeAssignment();
  assert.equal(h.writes(), 1); assert.ok(h.context.assignmentEditor); assert.equal(h.guard(), true);
  h.finish(); await pending;
  assert.equal(h.context.assignmentEditor, null); assert.equal(h.context.batchInProgress.current, false);
});

test('blur, session change and leaving the mode invalidate an in-flight assignment intent', async () => {
  for (const invalidate of ['blur', 'session', 'mode']) {
    const h = assignmentDialog(); h.handlers.openAssignment([{ id: 'one', checked: false }]);
    const pending = h.handlers.submitAssignment('other');
    if (invalidate === 'blur') h.blur();
    else if (invalidate === 'session') h.context.latestModeScope.current = {};
    else h.context.modeEpoch.current++;
    assert.equal(h.guard(), false);
    h.finish(); await pending;
    assert.equal(h.context.batchInProgress.current, false);
  }
});

test('direct remove is scoped, skips stale rows and submits once without confirmation', async () => {
  const scope = {};
  const item = freeItem('one');
  const writes: string[] = [];
  const context = {
    t: String, Alert: { alert: () => assert.fail('unexpected alert') },
    selecting: false, mutationBusy: false, removing: { current: false }, mounted: { current: true },
    modeScope: scope, latestModeScope: { current: scope }, currentItems: { current: [item] },
    listId: 'list', screenFocused: () => true, setItemMenu: () => {},
    deleteItem: async (id: string) => { writes.push(id); },
  };
  const handlers = callbacks('src/screens/ShoppingListDetailScreen.tsx', ['handleDelete'], context);
  context.latestModeScope.current = {};
  await handlers.handleDelete(item);
  context.latestModeScope.current = scope;
  await handlers.handleDelete(freeItem('gone'));
  assert.equal(writes.length, 0);
  await Promise.all([handlers.handleDelete(item), handlers.handleDelete(item)]);
  assert.deepEqual(writes, ['one']);
});
