import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { canDropOn, dropAssignee, itemsToDrop, movesSomething, withPendingMoves } from '../src/lib/shoppingDrop';
import { droppedOnGroup, shoppingDragRows, type ShoppingDragHeading, type ShoppingDragItem } from '../src/lib/shoppingDragRows';
import { resolveDrop, type DragRow } from '../src/components/norish/dragList/resolveDrop';
import { actorFromUser, isShoppingItemAssignable, type ShoppingActor } from '../src/lib/shoppingCollaboration';
import type { ShoppingModeGroup } from '../src/lib/shoppingMode';
import { SHOPPING_COLLABORATION_KEY, readShoppingCollaboration } from '../src/lib/shoppingCollaboration';
import type { ShoppingListItem } from '../src/types';

const group = (kind: ShoppingModeGroup['kind'], actorId?: string): ShoppingModeGroup => (kind === 'other'
  ? { kind, actor: { id: actorId ?? 'x', name: 'X' }, key: `other:${actorId}`, count: 1, sections: [] }
  : { kind, key: kind, count: 1, sections: [] });

test('a person\'s group or the unclaimed group receives a dropped item; the cart and unreadable items do not', () => {
  assert.equal(dropAssignee(group('mine'), 'me'), 'me');
  assert.equal(dropAssignee(group('other', 'sam'), 'me'), 'sam');
  assert.equal(dropAssignee(group('unclaimed'), 'me'), null);
  assert.equal(dropAssignee(group('cart'), 'me'), undefined);
  assert.equal(dropAssignee(group('unavailable'), 'me'), undefined);
});

test('only people this account may assign to receive a drop, like the Assign dialog', () => {
  const assignable = new Set(['me', 'sam']);
  assert.equal(canDropOn(group('mine'), 'me', assignable), true);
  assert.equal(canDropOn(group('other', 'sam'), 'me', assignable), true);
  assert.equal(canDropOn(group('other', 'guest'), 'me', assignable), false, 'Someone who claimed items but is outside the household');
  assert.equal(canDropOn(group('other', 'sam'), 'me', null), false, 'Members not read yet: only me and Unclaimed');
  assert.equal(canDropOn(group('unclaimed'), 'me', null), true);
  assert.equal(canDropOn(group('cart'), 'me', assignable), false);
});

const item = (id: string, owner: string | null): ShoppingListItem => ({
  id, shoppingListId: 'l', checked: false, position: 0,
  extras: { [SHOPPING_COLLABORATION_KEY]: JSON.stringify({ version: 1, addedBy: [], unknownHistory: true, assignedTo: owner ? { id: owner, name: owner } : null, checkedBy: null, checked: false }) },
});

test('dragging a selected item moves the whole selection; an unselected one moves alone', () => {
  const a = item('a', null);
  const b = item('b', null);
  const c = item('c', null);
  assert.deepEqual(itemsToDrop(a, [a, b]).map(entry => entry.id), ['a', 'b']);
  assert.deepEqual(itemsToDrop(c, [a, b]).map(entry => entry.id), ['c']);
});

test('dropping on the group an item already belongs to writes nothing', () => {
  assert.equal(movesSomething([item('a', 'sam')], 'sam'), false);
  assert.equal(movesSomething([item('a', 'sam'), item('b', null)], 'sam'), true);
});

test('a dropped item shows in its new group at once, before Mealie confirms', () => {
  const items = [item('a', null), item('b', 'sam')];
  const moved = withPendingMoves(items, new Map([['a', { id: 'kim', name: 'Kim' }], ['b', null]]));
  assert.equal(readShoppingCollaboration(moved[0]).assignedTo?.id, 'kim');
  assert.equal(readShoppingCollaboration(moved[1]).assignedTo, null);
  assert.equal(withPendingMoves(items, new Map()), items, 'Nothing pending keeps the same list');
});

test('a drop writes in the background, one after another, with no spinner', () => {
  const screen = readFileSync('src/screens/ShoppingListDetailScreen.tsx', 'utf8');
  const drop = screen.slice(screen.indexOf('const queueDrop'), screen.indexOf('const canDragItem'));
  assert.doesNotMatch(drop, /setClaimingBatch/);
  assert.match(drop, /setPendingMoves/);
  assert.doesNotMatch(screen, /shopping\.handledBy/, 'The groups already say who picks what');
});

test('shopping mode lets rows be dragged onto a person through Norish\'s drag list, whose photo sits beside their group', () => {
  const screen = readFileSync('src/screens/ShoppingListDetailScreen.tsx', 'utf8');
  assert.match(screen, /import \{ DragHandle, DragList, DragScrollView, useDragCard, useIsCarried, type Drop \} from '\.\.\/components\/norish\/dragList';/);
  assert.match(readFileSync('src/components/norish/dragList/DragList.tsx', 'utf8'), /activateAfterLongPress: HOLD_MS/);
  assert.match(screen, /\{shoppingMode \? <View style=\{styles\.dragList\}>\s*<DragList nested rows=\{dragRows\}/, 'Only shopping mode drags');
  assert.match(screen, /canLift=\{entry => canDragItem\(entry\.item\)\} sectionOf=\{dropSection\}/);
  assert.match(screen, /const canDragItem = \(item: ShoppingListItem\) => shoppingMode && !item\.checked && isShoppingItemAssignable\(item\)/);
  assert.match(screen, /dropAssignee\(group, user\.id\)/);
  assert.match(screen, /<ActorAvatar id=\{groupActorId\} size=\{32\} \/>/);
  assert.match(screen, /<DragScrollView onScroll=\{onTabBarScroll\}/, 'A carried row scrolls the page and holds it still');
  for (const gone of ['DragToAssign', 'dragGhost', 'ghostStyle', 'hoverKey', 'dropHover', 'zoneAt']) assert.doesNotMatch(screen, new RegExp(gone));
  const dropping = screen.slice(screen.indexOf('const dropOnGroup'), screen.indexOf('// Items with no structured food link'));
  assert.match(dropping, /return queueDrop\(items, /);
  assert.doesNotMatch(dropping, /position|reorder|api\./i, 'Dropping never writes an order to Mealie');
});

const groupOf = (kind: ShoppingModeGroup['kind'], items: ShoppingListItem[], actorId?: string): ShoppingModeGroup => ({
  ...group(kind, actorId), count: items.length,
  sections: [{ label: { id: 'fruit', name: 'Fruit' }, items: items.slice(0, 1) }, { label: null, items: items.slice(1) }],
});

test('the shopping groups become one drag list: a group heading, then each category card\'s title and articles', () => {
  const mine = groupOf('mine', [item('a', 'me'), item('b', 'me'), item('c', 'me')]);
  const unclaimed = groupOf('unclaimed', [item('d', null)]);
  const rows = shoppingDragRows([mine, unclaimed]);
  assert.deepEqual(rows.map(row => row.key), ['group:mine', 'label:mine:fruit', 'item:a', 'item:b', 'item:c', 'group:unclaimed', 'label:unclaimed:fruit', 'item:d']);
  const slices = rows.flatMap(row => row.kind === 'item' ? [[row.value.item.id, row.value.top, row.value.bottom, row.value.labelled]] : []);
  assert.deepEqual(slices, [['a', true, true, true], ['b', true, false, false], ['c', false, true, false], ['d', true, true, true]]);
  assert.equal(rows[0].kind === 'heading' && rows[0].value.type === 'group' && rows[0].value.first, true);
  assert.equal(rows[5].kind === 'heading' && rows[5].value.type === 'group' && rows[5].value.first, false);
});

test('a drop belongs to the group above it, through a category title too', () => {
  const rows = shoppingDragRows([groupOf('mine', [item('a', 'me'), item('b', 'me')]), groupOf('unclaimed', [item('d', null)])]);
  const into = (from: number, to: number) => droppedOnGroup(resolveDrop(rows, from, to)!)?.key ?? null;
  assert.equal(into(2, 6), 'unclaimed', 'Under the Unclaimed category title');
  assert.equal(into(6, 2), 'mine');
  assert.equal(into(6, 0), null, 'Above every group');
  assert.equal(resolveDrop(rows, 0, 3), null, 'A heading is never carried');
});

function screenHandlers(context: DragContext) {
  const names = ['queueDrop', 'canDragItem', 'liftItem', 'dropSection', 'dropOnGroup'];
  const path = 'src/screens/ShoppingListDetailScreen.tsx';
  const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const declarations: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && names.includes(node.name.text)) declarations.push(`const ${node.getText(file)};`);
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.equal(declarations.length, names.length);
  const program = declarations.join('\n') + `\nglobalThis.handlers = { ${names.join(', ')} };`;
  const sandbox = Object.assign(context, { handlers: {} });
  vm.runInNewContext(ts.transpileModule(program, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, sandbox);
  // SAFETY: the program above assigns exactly these handlers from the screen's own declarations.
  return sandbox.handlers as {
    queueDrop: (items: ShoppingListItem[], assignee: ShoppingActor | null) => boolean;
    canDragItem: (item: ShoppingListItem) => boolean;
    liftItem: (entry: ShoppingDragItem) => void;
    dropSection: (heading: ShoppingDragHeading) => string | null;
    dropOnGroup: (drop: NonNullable<ReturnType<typeof resolveDrop<ShoppingDragHeading, ShoppingDragItem>>>) => boolean;
  };
}

/** What the screen's drag handlers wrote, through the synthetic state setters. */
interface DragState {
  queued: { ids: string[]; assignee: ShoppingActor | null }[];
  pending: Map<string, ShoppingActor | null>;
  carrying: { id: string; ids: ReadonlySet<string> } | null;
  cleared: number;
}

function dragContext(selected: ShoppingListItem[]) {
  const state: DragState = { queued: [], pending: new Map(), carrying: null, cleared: 0 };
  const context = {
    shoppingMode: true, claimingBatch: false, user: { id: 'me', username: 'me', fullName: 'Me' }, assignableIds: new Set(['me', 'sam']),
    selectedItems: selected, batchInProgress: { current: false }, dropQueue: { current: state.queued },
    setPendingMoves: (next: (current: Map<string, ShoppingActor | null>) => Map<string, ShoppingActor | null>) => { state.pending = next(state.pending); },
    setCarrying: (next: DragState['carrying']) => { state.carrying = next; },
    clearSelection: () => { state.cleared++; }, runDropQueue: async () => undefined,
    isShoppingItemAssignable, itemsToDrop, canDropOn, dropAssignee, movesSomething, droppedOnGroup, actorFromUser,
  };
  return { state, context };
}
type DragContext = ReturnType<typeof dragContext>['context'];

function dragScreen(selected: ShoppingListItem[] = []) {
  const { state, context } = dragContext(selected);
  return { context, handlers: screenHandlers(context), queued: state.queued, pending: () => state.pending, carrying: () => state.carrying, cleared: () => state.cleared };
}

test('dropping a row on another person\'s group queues its reassignment and shows it there at once', () => {
  const sam = groupOf('other', [item('s', 'sam')], 'sam');
  const rows: DragRow<ShoppingDragHeading, ShoppingDragItem>[] = shoppingDragRows([groupOf('unclaimed', [item('a', null)]), sam]);
  const h = dragScreen();
  const drop = resolveDrop(rows, 2, 4)!;
  assert.equal(h.handlers.dropOnGroup(drop), true);
  assert.deepEqual(h.queued.map(job => [job.ids, job.assignee?.id ?? null]), [[['a'], 'sam']]);
  assert.equal(h.pending().get('a')?.id, 'sam');
  assert.equal(h.cleared(), 0, 'A single row leaves the selection alone');
});

test('a drop in its own group, on a group that takes none or while a batch is written puts the row back', () => {
  const rows = shoppingDragRows([groupOf('unclaimed', [item('a', null), item('b', null)]), groupOf('other', [item('g', 'guest')], 'guest'),
    groupOf('cart', [{ ...item('c', null), checked: true }])]);
  const h = dragScreen();
  assert.equal(h.handlers.dropOnGroup(resolveDrop(rows, 2, 4)!), false, 'Same group: nothing to write');
  assert.equal(h.handlers.dropOnGroup(resolveDrop(rows, 2, 6)!), false, 'Someone outside the household');
  assert.equal(h.handlers.dropOnGroup(resolveDrop(rows, 2, 9)!), false, 'The cart');
  h.context.batchInProgress.current = true;
  const mine = shoppingDragRows([groupOf('unclaimed', [item('a', null)]), groupOf('mine', [item('m', 'me')])]);
  assert.equal(h.handlers.dropOnGroup(resolveDrop(mine, 2, 4)!), false);
  assert.equal(h.queued.length, 0);
  const headings = rows.flatMap(row => row.kind === 'heading' && row.value.type === 'group' ? [row.value] : []);
  assert.deepEqual(headings.map(heading => h.handlers.dropSection(heading)), ['unclaimed', null, null], 'Only groups that take a drop are outlined');
});

test('a held row of the selection carries the whole selection, which is cleared once dropped', () => {
  const a = item('a', null);
  const b = item('b', null);
  const rows = shoppingDragRows([groupOf('unclaimed', [a, b]), groupOf('mine', [item('m', 'me')])]);
  const h = dragScreen([a, b]);
  const entry = rows[2].kind === 'item' ? rows[2].value : assert.fail('an article');
  h.handlers.liftItem(entry);
  assert.deepEqual([...h.carrying()!.ids], ['a', 'b']);
  assert.equal(h.handlers.dropOnGroup(resolveDrop(rows, 2, 6)!), true);
  assert.deepEqual(h.queued[0].ids, ['a', 'b']);
  assert.equal(h.queued[0].assignee?.id, 'me');
  assert.equal(h.cleared(), 1);
});

test('only rows still to take drag, and only in shopping mode', () => {
  const h = dragScreen();
  assert.equal(h.handlers.canDragItem(item('a', null)), true);
  assert.equal(h.handlers.canDragItem({ ...item('a', null), checked: true }), false, 'In the cart');
  h.context.claimingBatch = true;
  assert.equal(h.handlers.canDragItem(item('a', null)), false);
  h.context.claimingBatch = false;
  h.context.shoppingMode = false;
  assert.equal(h.handlers.canDragItem(item('a', null)), false);
});

test('after an assignment the list is re-read quietly, without the full-page spinner', () => {
  const hook = readFileSync('src/hooks/useShoppingLists.ts', 'utf8');
  const assign = hook.slice(hook.indexOf('const assignItems'), hook.indexOf('const deleteItem'));
  assert.match(assign, /await refresh\(true, true\)/);
  assert.doesNotMatch(assign, /await refresh\(\)/);
  assert.match(hook, /\(silent && !afterWrite && \(writing\.current \|\| reading\.current\)\)/, 'A read after our own write is not skipped');
});
