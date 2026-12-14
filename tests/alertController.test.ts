import assert from 'node:assert/strict';
import test from 'node:test';
import { AlertController, ROOT_ALERT_HOST, canDismissAlert } from '../src/lib/alertController';

test('alerts keep FIFO order, including a new alert created by a selected callback', () => {
  const controller = new AlertController();
  const first = controller.alert('First', undefined, [{ text: 'Continue', onPress: () => controller.alert('Nested') }]);
  const second = controller.alert('Second');
  assert.equal(controller.getSnapshot().alert?.id, first);
  controller.choose(first, 0);
  assert.equal(controller.getSnapshot().alert?.id, second);
  controller.choose(second, 0);
  assert.equal(controller.getSnapshot().alert?.title, 'Nested');
});

test('only a valid explicit action runs its callback, once, without onDismiss', () => {
  const controller = new AlertController();
  let confirmed = 0;
  let dismissed = 0;
  const id = controller.alert('Delete', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => { confirmed++; } }], { onDismiss: () => { dismissed++; } });
  controller.choose(id + 1, 1);
  controller.choose(id, 42);
  assert.equal(confirmed, 0);
  controller.choose(id, 1);
  controller.choose(id, 1);
  controller.dismiss(id);
  assert.equal(confirmed, 1);
  assert.equal(dismissed, 0);
});

test('Back/outside cancellation never confirms and prefers onDismiss over cancel callback', () => {
  const controller = new AlertController();
  let confirmed = 0;
  let cancelled = 0;
  let dismissed = 0;
  const id = controller.alert('Delete', undefined, [{ style: 'cancel', onPress: () => { cancelled++; } }, { style: 'destructive', onPress: () => { confirmed++; } }], { onDismiss: () => { dismissed++; } });
  assert.equal(canDismissAlert(controller.getSnapshot().alert!), true);
  controller.dismiss(id);
  controller.dismiss(id);
  assert.deepEqual({ confirmed, cancelled, dismissed }, { confirmed: 0, cancelled: 0, dismissed: 1 });
  const fallback = controller.alert('Cancel fallback', undefined, [{ style: 'cancel', onPress: () => { cancelled++; } }]);
  controller.dismiss(fallback);
  assert.equal(cancelled, 1);
});

test('acknowledgments require their action and explicit cancelable:false overrides a cancel button', () => {
  const controller = new AlertController();
  const notice = controller.alert('Saved');
  controller.dismiss(notice);
  assert.equal(controller.getSnapshot().alert?.id, notice);
  controller.choose(notice, 0);
  assert.equal(controller.getSnapshot().alert, null);
  const locked = controller.alert('Wait', undefined, [{ style: 'cancel' }], { cancelable: false });
  controller.dismiss(locked);
  assert.equal(controller.getSnapshot().alert?.id, locked);
  controller.choose(locked, 0);
  assert.equal(controller.getSnapshot().alert, null);
});

test('an async action remains sending until its own completion and exposes a later error notice', async () => {
  const controller = new AlertController();
  let phase = 'confirming';
  let rejectOperation!: (error: Error) => void;
  const operation = new Promise<void>((_, reject) => { rejectOperation = reject; });
  const id = controller.alert('Add recipe', undefined, [{ style: 'cancel' }, {
    onPress: async () => {
      phase = 'sending';
      try { await operation; } catch (error) { controller.alert('Error', error instanceof Error ? error.message : 'Unavailable'); } finally { phase = 'idle'; }
    },
  }], { onDismiss: () => { phase = 'idle'; } });
  controller.choose(id, 1);
  controller.dismiss(id);
  assert.equal(phase, 'sending');
  rejectOperation(new Error('Unavailable'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(phase, 'idle');
  assert.equal(controller.getSnapshot().alert?.message, 'Unavailable');
});

test('uncaught synchronous and asynchronous action failures reach the shared error reporter', async () => {
  const errors: Error[] = [];
  const controller = new AlertController(error => { errors.push(error); controller.alert('Error'); });
  const failure = new Error('Request failed');
  const first = controller.alert('Sync', undefined, [{ onPress: () => { throw failure; } }]);
  controller.choose(first, 0);
  assert.deepEqual(errors, [failure]);
  controller.choose(controller.getSnapshot().alert!.id, 0);
  const second = controller.alert('Async', undefined, [{ onPress: async () => { throw failure; } }]);
  controller.choose(second, 0);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(errors, [failure, failure]);
  assert.equal(controller.getSnapshot().alert?.title, 'Error');
});

test('modal hosts pause root alerts and only expose the deepest visible window', () => {
  const controller = new AlertController();
  const root = controller.alert('Root');
  const closeChild = controller.registerHost('child', 2);
  const child = controller.alert('Child');
  const closeParent = controller.registerHost('parent', 1);
  assert.equal(controller.getSnapshot().host, 'child');
  assert.equal(controller.getSnapshot().alert?.id, child);
  controller.choose(root, 0);
  assert.equal(controller.getSnapshot().alert?.id, child);
  controller.choose(child, 0);
  closeChild();
  assert.equal(controller.getSnapshot().host, 'parent');
  assert.equal(controller.getSnapshot().alert, null);
  closeParent();
  assert.equal(controller.getSnapshot().host, ROOT_ALERT_HOST);
  assert.equal(controller.getSnapshot().alert?.id, root);
});

test('closing a modal safely cancels all its queued prompts and preserves notices from the same turn', () => {
  const controller = new AlertController();
  let cancelled = 0;
  let confirmed = 0;
  const close = controller.registerHost('form');
  const prompt = controller.alert('Delete', undefined, [{ style: 'cancel', onPress: () => { cancelled++; } }, { style: 'destructive', onPress: () => { confirmed++; } }]);
  controller.alert('Another prompt', undefined, [{ onPress: () => { confirmed++; } }], { onDismiss: () => { cancelled++; } });
  const notice = controller.alert('Saved', 'Created just after setVisible(false).');
  close();
  close();
  controller.choose(prompt, 1);
  assert.equal(cancelled, 2);
  assert.equal(confirmed, 0);
  assert.equal(controller.getSnapshot().host, ROOT_ALERT_HOST);
  assert.equal(controller.getSnapshot().alert?.id, notice);
});

test('provider teardown only invokes cancellation and clears queued work', () => {
  const controller = new AlertController();
  let confirmed = 0;
  let cancelled = 0;
  controller.alert('Danger', undefined, [{ style: 'cancel', onPress: () => { cancelled++; } }, { style: 'destructive', onPress: () => { confirmed++; } }]);
  controller.clear();
  assert.equal(confirmed, 0);
  assert.equal(cancelled, 1);
  assert.equal(controller.getSnapshot().alert, null);
});

test('iOS can consume an action once and defer its callback until native dismissal completes', () => {
  const controller = new AlertController();
  let started = 0;
  let deferred: (() => void) | undefined;
  const id = controller.alert('Photo', undefined, [{ onPress: () => { started++; controller.alert('Follow-up'); } }]);
  controller.choose(id, 0, callback => { deferred = callback; });
  controller.choose(id, 0);
  assert.equal(started, 0);
  assert.equal(controller.getSnapshot().alert, null);
  deferred?.();
  assert.equal(started, 1);
  assert.equal(controller.getSnapshot().alert?.title, 'Follow-up');
});

test('a disabled menu action cannot execute or consume the menu, including deferred dispatch', () => {
  const controller = new AlertController();
  let started = 0;
  let dispatched = 0;
  const id = controller.alert('Recipe actions', undefined, [
    { text: 'Export', icon: 'download', disabled: true, onPress: () => { started++; } },
    { text: 'Edit', icon: 'pencil', onPress: () => { started++; } },
  ], { cancelable: true, presentation: 'menu' });
  controller.choose(id, 0, callback => { dispatched++; callback(); });
  controller.choose(id, 0);
  assert.equal(started, 0);
  assert.equal(dispatched, 0);
  assert.equal(controller.getSnapshot().alert?.id, id);
  controller.choose(id, 1);
  controller.choose(id, 1);
  assert.equal(started, 1);
  assert.equal(controller.getSnapshot().alert, null);
});

test('dismissing a contextual menu does not start any management action', () => {
  const controller = new AlertController();
  let started = 0;
  let dismissed = 0;
  const id = controller.alert('Recipe actions', undefined, [
    { text: 'Favorite', icon: 'heart', selected: true, onPress: () => { started++; } },
    { text: 'Delete', icon: 'trash', style: 'destructive', onPress: () => { started++; } },
  ], { cancelable: true, presentation: 'menu', onDismiss: () => { dismissed++; } });
  assert.equal(controller.getSnapshot().alert?.buttons[0].selected, true);
  controller.dismiss(id);
  controller.choose(id, 1);
  controller.dismiss(id);
  assert.equal(started, 0);
  assert.equal(dismissed, 1);
  assert.equal(controller.getSnapshot().alert, null);
});
