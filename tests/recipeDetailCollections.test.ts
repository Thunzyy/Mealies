import { compactDuration } from '../src/lib/compactDuration';
import * as quantityFormat from '../src/lib/quantityFormat';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { ingredientPresentation } from '../src/lib/ingredientPresentation';
import type { RecipeShareToken, ShoppingList } from '../src/types';

interface Element {
  type: string;
  props: {
    children?: unknown;
    actions?: Element;
    leading?: Element;
    confirm?: Element['props'];
    accessibilityState?: { checked?: boolean };
    visible?: boolean;
    label?: string;
    accessibilityLabel?: string;
    accessibilityRole?: string;
    disabled?: boolean;
    onPress?: () => void;
    onIncrement?: () => void;
    onShop?: () => void;
    onAddToShopping?: () => void;
    onDismiss?: () => void;
    onRequestClose?: () => void;
    onClose?: () => void;
    onBack?: () => void;
    busy?: boolean;
  };
}
interface EffectSlot { deps: readonly unknown[]; cleanup?: () => void }
interface MemoSlot<T> { deps: readonly unknown[]; value: T }
interface ApiDeferred<T> { resolve: (value: T) => void; reject: (cause: Error) => void }
interface Notice { buttons: Array<{ text: string; onPress?: () => void }> }
interface ScreenProps { navigation: object; route: { params: { slug: string; name: string } } }
interface TestModule { default: (props: ScreenProps) => Element }
const sameDeps = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((item, index) => Object.is(item, b[index]));
const drain = () => new Promise<void>(resolve => setImmediate(resolve));
const source = ts.transpileModule(readFileSync('src/screens/RecipeDetailScreen.tsx', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function harness(savedDefault: string | null = null, platform: 'android' | 'ios' = 'android', warm = false, recipeInstructions: { text: string }[] = []) {
  const slots: unknown[] = [];
  const effects: Array<() => void> = [];
  const shares: ApiDeferred<RecipeShareToken[]>[] = [];
  const lists: ApiDeferred<{ items: ShoppingList[] }>[] = [];
  const creations: ApiDeferred<RecipeShareToken>[] = [];
  const deletions: ApiDeferred<void>[] = [];
  const notices: Notice[] = [];
  let recipeReads = 0;
  const fixture = (requestedSlug: string) => ({ id: requestedSlug, slug: requestedSlug, name: requestedSlug, recipeIngredient: [{ quantity: 1, food: { id: 'lemon', name: 'citron' } }, { quantity: 2, food: { id: 'apple', name: 'pomme' } }], recipeInstructions, recipeCategory: [], notes: [], assets: [], tools: [] });
  let shoppingWrites = 0;
  let writesAfterUnmount = 0;
  let mounted = true;
  let slug = 'synthetic-recipe';
  let account = 'synthetic-user';
  let cursor = 0;
  let dirty = false;
  let tree: Element;
  // SAFETY: hook positions have stable types and each slot initializes before use.
  const slot = <T>(index: number): T => slots[index] as T;
  const deferred = <T>(requests: ApiDeferred<T>[]) => new Promise<T>((resolve, reject) => requests.push({ resolve, reject }));
  const react = {
    useState<T>(initial: T | (() => T)) {
      const index = cursor++;
      if (!(index in slots)) {
        // eslint-disable-next-line anti-slop/no-runtime-typeof
        if (typeof initial === 'function') {
          // SAFETY: React invokes a functional initializer without arguments.
          const initialize = initial as () => T;
          slots[index] = initialize();
        } else slots[index] = initial;
      }
      return [slot<T>(index), (next: T | ((previous: T) => T)) => {
        if (!mounted) writesAfterUnmount++;
        // SAFETY: a functional state updater accepts the previous slot value.
        // eslint-disable-next-line anti-slop/no-runtime-typeof
        const value = typeof next === 'function' ? (next as (previous: T) => T)(slot<T>(index)) : next;
        if (!Object.is(value, slots[index])) { slots[index] = value; dirty = true; }
      }] as const;
    },
    useRef<T>(initial: T) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slot<{ current: T }>(index);
    },
    useEffect(effect: () => void | (() => void), deps: readonly unknown[]) {
      const index = cursor++;
      const previous = slot<EffectSlot | undefined>(index);
      if (previous && sameDeps(previous.deps, deps)) return;
      const state: EffectSlot = { deps };
      slots[index] = state;
      effects.push(() => {
        previous?.cleanup?.();
        const cleanup = effect();
        if (cleanup) state.cleanup = cleanup;
      });
    },
    useMemo<T>(factory: () => T, deps: readonly unknown[]) {
      const index = cursor++;
      const previous = slot<MemoSlot<T> | undefined>(index);
      if (!previous || !sameDeps(previous.deps, deps)) slots[index] = { deps, value: factory() };
      return slot<MemoSlot<T>>(index).value;
    },
    useCallback<T>(callback: T, deps: readonly unknown[]) { return react.useMemo(() => callback, deps); },
  };
  const t = (key: string) => key;
  const jsx = (type: string, props: Element['props']) => ({ type, props });
  const dependencies = new Map<string, unknown>(Object.entries({
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '../components/DelayedSpinner': { __esModule: true, default: 'DelayedSpinner' },
    'react-native': { Platform: { OS: platform }, ...Object.fromEntries(['ActivityIndicator', 'Image', 'ScrollView', 'Text', 'TouchableOpacity', 'View'].map(name => [name, name])), StyleSheet: { create: () => ({}) } },
    '@react-navigation/native': { useFocusEffect: (callback: () => void) => react.useEffect(callback, [callback]), useIsFocused: () => true, usePreventRemove: () => {} },
    '../navigation/sheetFocus': { useFocusEffectBesideSheets: (callback: () => void) => react.useEffect(callback, [callback]) },
    '@react-navigation/bottom-tabs': { useBottomTabBarHeight: () => 64 },
    '../navigation/tabBarMinimize': { useTabBarScroll: () => () => undefined },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) },
    'expo-print': {},
    '@react-native-async-storage/async-storage': { __esModule: true, default: { getItem: async () => savedDefault } },
    '../lib/successHaptic': { successHaptic: () => undefined },
    '../lib/shoppingPreference': { shoppingPreferenceKey: () => 'synthetic-default' },
    'react-i18next': { useTranslation: () => ({ t, i18n: { language: 'fr' } }) },
    '../i18n': { __esModule: true, default: { t } },
    '../context/AuthContext': { useAuth: () => ({ serverUrl: 'https://synthetic-mealie.example', user: { id: account } }) },
    '../context/FavoritesContext': { useFavorites: () => ({ isFavorite: () => false, isFavoriteSaving: () => false }) },
    '../hooks/useRecipeMedia': { useRecipeMedia: () => ({ imgError: false }) },
    '../hooks/useAuthenticatedImage': { useAuthenticatedImage: () => null },
    '../lib/browserTransport': {},
    '../lib/shoppingCollaboration': {},
    '../lib/shoppingMerge': {},
    '../lib/saveFile': {},
    '../lib/recipePdf': {},
    '../lib/categoryLabel': {},
    '../lib/ingredientPresentation': { ingredientPresentation },
    '../components/CataloguePhoto': { __esModule: true, default: 'CataloguePhoto' },
    '../components/norish/Card': { Card: 'Card', CardRow: 'CardRow' }, '../components/norish/Checkmark': { Tick: 'Tick' },
    '../components/norish/IconButton': { IconButton: 'IconButton' }, '../components/norish/PillButton': { PillButton: 'PillButton' },
    '../components/norish/Stepper': { Stepper: 'Stepper' },
    '../components/norish/StarRating': { StarRating: 'StarRating' },
    '../lib/countdown': {},
    '../lib/compactDuration': { compactDuration },
    '../lib/timeEstimate': { displayCookTime: () => '', formatTimeText: () => '', estimatePrepMinutes: () => null, estimateCookMinutes: () => null },
    '../lib/recipeNutrition': { headerCalories: () => null },
    '../lib/unitConversion': { getUnitSystemPreference: async () => 'original' },
    '../lib/quantityFormat': quantityFormat,
    '../lib/appAlert': { AppAlert: { alert: (_title: string, _message: string | undefined, buttons: Notice['buttons']) => notices.push({ buttons }) } },
    '../lib/recipeChanges': { getRecipeRevision: () => 0 },
    '../lib/stepMedia': { splitStepMedia: (text: string) => ({ text, images: [] }) },
    '../lib/mealieApi': { api: {
      peekRating: () => undefined,
      peekRecipe: () => warm ? { recipe: fixture(slug), at: Date.now(), revision: 0 } : undefined,
      previewRecipe: () => ({ name: 'Immediate title' }),
      getRecipe: async (requestedSlug: string) => { recipeReads++; return fixture(requestedSlug); },
      getMyRating: async () => ({ rating: null }),
      getShareTokens: () => deferred(shares), getShoppingLists: () => deferred(lists),
      createShareToken: () => deferred(creations), deleteShareToken: () => deferred(deletions),
      addRecipesToShoppingList: async () => { shoppingWrites++; },
    } },
    '../theme': { useTheme: () => ({ colors: {} }), useThemedStyles: () => ({}), layout: { screenInset: 20 }, spacing: { xs: 4 } },
    ...Object.fromEntries(['AppModal', 'RecipeNoteContent', 'RecipeFooter', 'PortionDialog', 'RecipeNutrition', 'RecipeDeclaredNutrition', 'AppIcon', 'ActionButton', 'AppCard', 'ScreenHeading', 'RecipeIngredients', 'RecipeHeaderSummary', 'RecipePlanDialog', 'AppSheet', 'RecipeAttachments', 'CookModeModal', 'StepPhoto', 'PrepCookBar', 'HeroFade'].map(name => [`../components/${name}`, { __esModule: true, default: name }])),
  }));
  const exports = {};
  vm.runInNewContext(source, { exports, Error, require: (name: string) => {
    assert.ok(dependencies.has(name), `Unexpected runtime dependency: ${name}`);
    return dependencies.get(name);
  } });
  // SAFETY: the actual screen runs against synthetic platform and API boundaries.
  const module = exports as TestModule;
  const render = () => {
    let passes = 0;
    do {
      assert.ok(passes++ < 10, 'Screen must settle after effects');
      dirty = false; cursor = 0;
      tree = module.default({ navigation: {}, route: { params: { slug, name: slug } } });
      while (effects.length) effects.shift()!();
    } while (dirty);
  };
  const nodes = (node = tree): Element[] => {
    if ((node.type === 'AppSheet' || node.type === 'AppModal') && !node.props.visible) return [];
    // A sheet's header confirm is a plain object: it shows here as a `confirm` element.
    const confirm = node.props.confirm ? [{ type: 'confirm', props: node.props.confirm }] : [];
    const children = [node.props.children, node.props.actions, node.props.leading, confirm].flat(Infinity);
    // SAFETY: JSX nodes produced by this harness carry the props field.
    const elements = children.filter(child => child && Object.hasOwn(Object(child), 'props')) as Element[];
    return [node, ...elements.flatMap(child => nodes(child))];
  };
  const action = (label: string) => {
    const element = nodes().find(node => node.props.label === label || node.props.accessibilityLabel === label);
    assert.ok(element?.props.onPress, `Missing action: ${label}`);
    return element;
  };
  const press = (label: string) => { const node = action(label); if (!node.props.disabled) node.props.onPress!(); render(); };
  const open = (kind: 'shares' | 'lists') => {
    if (kind === 'shares') {
      press('recipeDetail.actionsTitle');
      press('recipeDetail.share');
    } else {
      const header = nodes().find(node => node.type === 'RecipeHeaderSummary');
      assert.ok(header?.props.onShop); header.props.onShop();
    }
    render();
  };
  render();
  return {
    recipeReads: () => recipeReads, shares, lists, creations, deletions, notices, nodes, action, press, open, render,
    ready: async () => { await drain(); render(); },
    // A card row shows its text as its label.
    text: (value: string) => nodes().some(node => node.props.children === value || (node.type === 'CardRow' && node.props.label === value)),
    // The open sheet's header left item: Back inside a second step, Close otherwise; both wait while it is busy.
    close: () => {
      const sheet = nodes().find(node => node.type === 'AppSheet' || node.type === 'AppModal');
      const leave = sheet?.props.onRequestClose ?? sheet?.props.onBack ?? sheet?.props.onClose;
      assert.ok(leave);
      if (!sheet?.props.busy) leave();
      render();
    },
    changeRecipe: (nextSlug: string) => { slug = nextSlug; render(); },
    changeAccount: () => { account = 'second-synthetic-user'; render(); },
    unmount: () => {
      for (const state of slots) {
        // SAFETY: only effect slots expose cleanup; optional access skips other hooks.
        const effect = state as EffectSlot | undefined;
        effect?.cleanup?.();
      }
      mounted = false;
    },
    writes: () => creations.length + deletions.length + shoppingWrites,
    writesAfterUnmount: () => writesAfterUnmount,
  };
}

const token: RecipeShareToken = { id: 'synthetic-share', recipeId: 'synthetic-recipe', groupId: 'synthetic-group', createdAt: '2026-10-21T12:00:00Z', expiresAt: '2027-01-01T12:00:00Z' };
const list: ShoppingList = { id: 'synthetic-list', groupId: 'synthetic-group', householdId: 'synthetic-household', name: 'Synthetic shopping list' };

test('iOS waits for dismissal before opening Share and discards a stale recipe action', async () => {
  const h = harness(null, 'ios'); await h.ready();
  const selectShare = () => {
    h.press('recipeDetail.actionsTitle');
    const dismiss = h.nodes().find(node => node.type === 'AppModal')?.props.onDismiss;
    assert.ok(dismiss);
    h.press('recipeDetail.share');
    return dismiss;
  };
  const stale = selectShare();
  h.changeRecipe('another-recipe'); await h.ready();
  stale();
  assert.equal(h.shares.length, 0);
  const dismiss = selectShare();
  assert.equal(h.shares.length, 0);
  dismiss();
  dismiss();
  assert.equal(h.shares.length, 1);
});

test('closing recipe actions does nothing and a double tap on Delete asks only once', async () => {
  const h = harness(); await h.ready();
  h.press('recipeDetail.actionsTitle');
  h.close();
  assert.equal(h.notices.length, 0);
  assert.equal(h.shares.length, 0);
  h.press('recipeDetail.actionsTitle');
  const remove = h.action('recipeDetail.deleteRecipeButton').props.onPress!;
  remove();
  remove();
  h.render();
  assert.equal(h.notices.length, 1);
  assert.ok(h.notices[0].buttons.some(button => button.text === 'common.cancel'));
  assert.ok(h.notices[0].buttons.some(button => button.text === 'recipeDetail.delete'));
});

test('share links distinguish a failed read from empty success and require explicit retry before creation', async () => {
  const h = harness(); await h.ready(); h.open('shares');
  assert.equal(h.action('recipeDetail.newShareLinkButton').props.disabled, true);
  h.action('recipeDetail.newShareLinkButton').props.onPress!();
  assert.equal(h.writes(), 0, 'The handler also guards an unknown read before disabled props render');
  assert.equal(h.text('recipeDetail.noShareLinks'), false);
  h.shares[0].reject(new Error('Synthetic read failure')); await h.ready();
  assert.equal(h.text('recipeDetail.shareLinksLoadError'), true);
  assert.equal(h.text('recipeDetail.noShareLinks'), false);
  h.press('recipeDetail.newShareLinkButton');
  assert.equal(h.writes(), 0);
  const retry = h.action('common.retry').props.onPress!;
  retry(); retry(); h.render();
  assert.equal(h.shares.length, 2, 'Rapid retry presses share the pending read');
  h.shares[1].resolve([]); await h.ready();
  assert.equal(h.text('recipeDetail.shareLinksLoadError'), false);
  assert.equal(h.text('recipeDetail.noShareLinks'), true);
  assert.equal(h.writes(), 0);
  const create = h.action('recipeDetail.newShareLinkButton').props.onPress!;
  create(); create(); h.render();
  assert.equal(h.creations.length, 1, 'An explicit creation dispatches once before React renders');
  h.creations[0].resolve(token); await h.ready();
  assert.equal(h.text('recipeDetail.noShareLinks'), false);
});

test('a failed refresh preserves existing share links and blocks removal until recovery', async () => {
  const h = harness(); await h.ready(); h.open('shares');
  h.shares[0].resolve([token]); await h.ready(); h.close(); h.open('shares');
  h.shares[1].reject(new Error('Synthetic refresh failure')); await h.ready();
  assert.equal(h.text('recipeDetail.shareLinksLoadError'), true);
  assert.equal(h.text('recipeDetail.noShareLinks'), false);
  assert.equal(h.text('https://synthetic-mealie.example/g/home/shared/r/synthetic-share'), true);
  h.press('recipeDetail.removeAction');
  assert.equal(h.writes(), 0);
  h.press('common.retry'); h.shares[2].resolve([token]); await h.ready();
  assert.equal(h.action('recipeDetail.removeAction').props.disabled, false);
  assert.equal(h.writes(), 0);
  const remove = h.action('recipeDetail.removeAction').props.onPress!;
  remove(); remove(); h.render();
  assert.equal(h.deletions.length, 1, 'Removing a known token also rejects rapid duplicate dispatch');
  h.deletions[0].resolve(); await h.ready();
});

test('shopping list failures support retry to populated and truly empty results without writes', async () => {
  const h = harness(); await h.ready(); h.open('lists');
  assert.equal(h.text('recipeDetail.noShoppingLists'), false);
  h.lists[0].reject(new Error('Synthetic read failure')); await h.ready();
  assert.equal(h.text('recipeDetail.shoppingListsLoadError'), true);
  assert.equal(h.text('recipeDetail.noShoppingLists'), false);
  h.press('common.retry'); h.lists[1].resolve({ items: [list] }); await h.ready();
  h.press(list.name);
  assert.equal(h.writes(), 0, 'Selecting a destination only opens its confirmation');
  h.close(); h.close(); h.open('lists'); h.lists[2].resolve({ items: [] }); await h.ready();
  assert.equal(h.text('recipeDetail.noShoppingLists'), true);
  assert.equal(h.text('recipeDetail.shoppingListsLoadError'), false);
  assert.equal(h.writes(), 0);
});

for (const kind of ['shares', 'lists'] as const) {
  test(`${kind}: closing a pending read and reopening ignores the old success and failure`, async () => {
    for (const failOld of [false, true]) {
      const h = harness(); await h.ready(); h.open(kind); h.close(); h.open(kind);
      const pending = kind === 'shares' ? h.shares : h.lists;
      if (failOld) pending[0].reject(new Error('Obsolete synthetic failure'));
      else if (kind === 'shares') h.shares[0].resolve([token]);
      else h.lists[0].resolve({ items: [list] });
      await h.ready();
      assert.equal(h.nodes().filter(node => node.props.accessibilityRole === 'alert').length, 0);
      assert.ok(h.nodes().some(node => node.type === 'DelayedSpinner'));
      assert.equal(h.text('https://synthetic-mealie.example/g/home/shared/r/synthetic-share'), false);
      assert.equal(h.nodes().some(node => node.props.label === list.name), false);
      if (kind === 'shares') h.shares[1].resolve([]); else h.lists[1].resolve({ items: [] });
      await h.ready();
      assert.equal(h.text(kind === 'shares' ? 'recipeDetail.noShareLinks' : 'recipeDetail.noShoppingLists'), true);
      assert.equal(h.writes(), 0);
    }
  });

  test(`${kind}: recipe/account changes and unmount invalidate the pending read`, async () => {
    for (const change of ['recipe', 'account', 'unmount']) {
      const h = harness(); await h.ready(); h.open(kind);
      if (change === 'recipe') { h.changeRecipe('second-synthetic-recipe'); await h.ready(); }
      else if (change === 'account') h.changeAccount();
      else h.unmount();
      if (kind === 'shares') h.shares[0].resolve([token]); else h.lists[0].resolve({ items: [list] });
      await drain();
      if (change !== 'unmount') {
        h.render(); h.open(kind);
        assert.equal(h.text('https://synthetic-mealie.example/g/home/shared/r/synthetic-share'), false);
        assert.equal(h.nodes().some(node => node.props.label === list.name), false);
      }
      assert.equal(h.writesAfterUnmount(), 0);
      assert.equal(h.writes(), 0);
    }
  });
}


test('default shopping list opens ingredient preview; all selected, Back chooses another list without losing exclusions', async () => {
  const h = harness(list.id); await h.ready(); h.open('lists');
  const other = { ...list, id: 'other-list', name: 'Other list' };
  h.lists[0].resolve({ items: [list, other] }); await h.ready();
  const rows = () => h.nodes().filter(node => node.props.accessibilityRole === 'checkbox');
  assert.equal(rows().length, 2);
  assert.ok(rows().every(node => node.props.accessibilityState?.checked));
  const excluded = rows()[0].props.accessibilityLabel!;
  h.press(excluded);
  const increase = h.nodes().find(node => node.type === 'Stepper')?.props.onIncrement;
  assert.ok(increase);
  increase(); h.render();
  assert.deepEqual(rows().map(row => row.props.accessibilityLabel), ['2 citron', '4 pomme']);
  assert.equal(rows()[0].props.accessibilityState?.checked, false);
  assert.equal(rows().filter(node => node.props.accessibilityState?.checked).length, 1);
  const back = h.nodes().find(node => node.type === 'AppSheet')?.props.onBack;
  assert.ok(back); back(); h.render();
  assert.ok(h.action(other.name));
  h.press(other.name);
  assert.equal(rows().filter(node => node.props.accessibilityState?.checked).length, 1);
  assert.equal(h.nodes().some(node => node.props.label === 'shopping.selectAll'), true);
  h.press('shopping.selectAll');
  assert.ok(rows().every(node => node.props.accessibilityState?.checked));
  h.press('shopping.deselectAll');
  assert.equal(h.action('recipeDetail.confirmAddToListAction').props.disabled, true);
  assert.equal(h.writes(), 0);
  h.close(); h.close(); h.open('lists');
  h.lists[1].resolve({ items: [list] }); await h.ready();
  assert.ok(rows().every(node => node.props.accessibilityState?.checked));
});

test('first render shows the card preview or the complete warm recipe without another read', async () => {
  const cold = harness();
  assert.ok(cold.text('Immediate title'));
  await cold.ready();
  assert.equal(cold.recipeReads(), 1);
  const warm = harness(null, 'android', true);
  assert.ok(warm.nodes().some(node => node.type === 'RecipeHeaderSummary'));
  await warm.ready();
  assert.equal(warm.recipeReads(), 0);
});

test('tapping a preparation row swaps its number for a completed circle and back locally', async () => {
  const h = harness(null, 'ios', false, [{ text: 'Mix' }]);
  await h.ready();
  const row = 'cookMode.stepLabel. Mix';
  const ticks = () => h.nodes().filter(node => node.type === 'Tick').length;
  const before = ticks();
  assert.equal(h.action(row).props.accessibilityState?.checked, false);
  h.press(row);
  assert.equal(h.action(row).props.accessibilityState?.checked, true);
  assert.equal(ticks(), before + 1);
  h.press(row);
  assert.equal(h.action(row).props.accessibilityState?.checked, false);
  assert.equal(ticks(), before);
  assert.equal(h.writes(), 0);
});

test('the ingredients footer opens the same shopping picker as the header without adding anything', async () => {
  const h = harness();
  await h.ready();
  const footer = h.nodes().find(node => node.type === 'RecipeIngredients')?.props.onAddToShopping;
  assert.ok(footer);
  assert.equal(footer, h.nodes().find(node => node.type === 'RecipeHeaderSummary')?.props.onShop);
  footer();
  h.render();
  assert.equal(h.lists.length, 1);
  h.lists[0].resolve({ items: [list] });
  await h.ready();
  h.close();
  assert.equal(h.writes(), 0);
});
