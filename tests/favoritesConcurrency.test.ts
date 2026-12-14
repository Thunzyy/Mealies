import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import type { RecipeSummary } from '../src/types';
import type { useFavorites } from '../src/context/FavoritesContext';

type FavoritesValue = ReturnType<typeof useFavorites>;
interface Element {
  type: string;
  props: { children?: unknown; value?: FavoritesValue; accessibilityState?: { selected?: boolean; disabled?: boolean; busy?: boolean }; disabled?: boolean; loading?: boolean; onPress?: () => void };
}
interface Frame { slots: unknown[]; effects: Array<() => void>; cursor: number; mounted: boolean; dirty: boolean; writesAfterUnmount: number }
interface EffectSlot { deps: readonly unknown[]; cleanup?: () => void }
interface MemoSlot<T> { deps: readonly unknown[]; value: T }
interface ReadRequest { userId: string; resolve: (ids: Set<string>) => void; reject: (error: Error) => void }
interface WriteRequest { userId: string; slug: string; operation: 'add' | 'remove'; resolve: () => void; reject: (error: Error) => void }
interface ProviderModule { FavoritesProvider: (props: { children?: string }) => Element }
interface CardModule { default: (props: { recipe: RecipeSummary; onPress: () => void }) => Element }
const sameDeps = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
const drain = () => new Promise<void>(resolve => setImmediate(resolve));
const compile = (path: string) => ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const providerSource = compile('src/context/FavoritesContext.tsx');
const cardSource = compile('src/components/RecipeCard.tsx');
const detailText = readFileSync('src/screens/RecipeDetailScreen.tsx', 'utf8');
const detailAst = ts.createSourceFile('RecipeDetailScreen.tsx', detailText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let detailHeart: ts.JsxSelfClosingElement | undefined;
const visit = (node: ts.Node) => {
  if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(detailAst) === 'ActionButton'
    && node.attributes.properties.some(attribute => ts.isJsxAttribute(attribute) && attribute.name.getText(detailAst) === 'icon'
      && attribute.initializer && ts.isStringLiteral(attribute.initializer) && attribute.initializer.text === 'heart')) detailHeart = node;
  ts.forEachChild(node, visit);
};
visit(detailAst);
assert.ok(detailHeart, 'Exercise the actual detail heart control');
const detailStart = detailText.indexOf('  const favorite = isFavorite');
const detailEnd = detailText.indexOf('  const openActions', detailStart);
assert.ok(detailStart >= 0 && detailEnd > detailStart);
const detailProgram = ts.transpileModule(`${detailText.slice(detailStart, detailEnd)}\nglobalThis.detailControl = ${detailHeart.getText(detailAst)};`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const recipe: RecipeSummary = { id: 'synthetic-recipe', slug: 'synthetic-recipe', name: 'Synthetic recipe', userId: 'synthetic-user', groupId: 'synthetic-group', tags: [], recipeCategory: [] };

function harness() {
  const reads: ReadRequest[] = [];
  const writes: WriteRequest[] = [];
  let auth = { serverUrl: 'https://synthetic-favorites.example', user: { id: 'first-user' } };
  let value: FavoritesValue;
  let active: Frame;
  let opens = 0;
  const detailAlerts: string[] = [];
  const favoriteWrite = { current: false };
  let detailSaving = false;
  const frame = (): Frame => ({ slots: [], effects: [], cursor: 0, mounted: true, dirty: false, writesAfterUnmount: 0 });
  const providerFrame = frame();
  const cardFrames = [frame(), frame()];
  // SAFETY: each frame has stable hook positions, initialized before reading.
  const slot = <T>(owner: Frame, index: number): T => owner.slots[index] as T;
  const react = {
    createContext: () => ({ Provider: 'FavoritesProvider' }),
    useState<T>(initial: T) {
      const owner = active; const index = owner.cursor++;
      if (!(index in owner.slots)) owner.slots[index] = initial;
      return [slot<T>(owner, index), (next: T | ((previous: T) => T)) => {
        if (!owner.mounted) owner.writesAfterUnmount++;
        // SAFETY: functional React updaters accept the previous slot value.
        // eslint-disable-next-line anti-slop/no-runtime-typeof
        owner.slots[index] = typeof next === 'function' ? (next as (previous: T) => T)(slot<T>(owner, index)) : next;
        owner.dirty = true;
      }] as const;
    },
    useRef<T>(initial: T) {
      const owner = active; const index = owner.cursor++;
      if (!(index in owner.slots)) owner.slots[index] = { current: initial };
      return slot<{ current: T }>(owner, index);
    },
    useCallback<T>(callback: T, deps: readonly unknown[]) {
      const owner = active; const index = owner.cursor++; const previous = slot<MemoSlot<T> | undefined>(owner, index);
      if (!previous || !sameDeps(previous.deps, deps)) owner.slots[index] = { deps, value: callback };
      return slot<MemoSlot<T>>(owner, index).value;
    },
    useEffect(effect: () => void | (() => void), deps: readonly unknown[]) {
      const owner = active; const index = owner.cursor++; const previous = slot<EffectSlot | undefined>(owner, index);
      if (previous && sameDeps(previous.deps, deps)) return;
      const state: EffectSlot = { deps }; owner.slots[index] = state;
      owner.effects.push(() => { previous?.cleanup?.(); const cleanup = effect(); if (cleanup) state.cleanup = cleanup; });
    },
  };
  const jsx = (type: string, props: Element['props']) => ({ type, props });
  const api = {
    getFavoriteRecipeIds: (userId: string) => new Promise<Set<string>>((resolve, reject) => reads.push({ userId, resolve, reject })),
    addFavorite: (userId: string, slug: string) => new Promise<void>((resolve, reject) => writes.push({ userId, slug, operation: 'add', resolve, reject })),
    removeFavorite: (userId: string, slug: string) => new Promise<void>((resolve, reject) => writes.push({ userId, slug, operation: 'remove', resolve, reject })),
  };
  const dependencies = new Map<string, unknown>(Object.entries({
    react, 'react/jsx-runtime': { jsx, jsxs: jsx }, './AuthContext': { useAuth: () => auth }, '../context/AuthContext': { useAuth: () => auth },
    '../lib/mealieApi': { api }, '../lib/recipeChanges': { getRecipeRevision: () => 0 }, '../context/FavoritesContext': { useFavorites: () => value },
    'react-native': { ActivityIndicator: 'ActivityIndicator', Image: 'Image', Text: 'Text', TouchableOpacity: 'TouchableOpacity', View: 'View', StyleSheet: { create: () => ({}) } },
    'react-i18next': { useTranslation: () => ({ t: (key: string) => key }) },
    '../lib/categoryLabel': {}, '../lib/timeEstimate': { formatTimeText: () => '' },
    '../lib/compactDuration': { compactDuration: (value: string) => value },
    '../hooks/useAuthenticatedImage': { useAuthenticatedImage: () => null },
    // Expanded cards read nutrition; these tests render the default row, which reads nothing.
    '../lib/planningNutrition': { planningNutrients: () => [] },
    '../lib/recipeNutritionIndex': { recipeNutritionIndex: { peek: () => undefined, read: () => new Promise(() => undefined) } },
    './PlanningNutrition': { PlanningEntryNutrition: 'PlanningEntryNutrition', usePlanningNutritionText: () => ({ spoken: () => '' }) },
    '../theme': { useTheme: () => ({ colors: {} }), useThemedStyles: () => ({}) },
    './AppCard': { __esModule: true, default: 'AppCard' }, './AppIcon': { __esModule: true, default: 'AppIcon' },
    './norish/PressTap': { PressTap: 'PressTap', PressTapTarget: 'PressTapTarget' },
  }));
  const require = (name: string) => { assert.ok(dependencies.has(name), `Unexpected dependency: ${name}`); return dependencies.get(name); };
  const providerExports = {}; const cardExports = {};
  vm.runInNewContext(providerSource, { exports: providerExports, Error, require });
  vm.runInNewContext(cardSource, { exports: cardExports, require });
  // SAFETY: executing the real modules populated their component exports.
  const provider = providerExports as ProviderModule;
  // SAFETY: RecipeCard's real default export uses the synthetic context above.
  const card = cardExports as CardModule;
  const render = () => {
    let passes = 0;
    do {
      assert.ok(passes++ < 10, 'Provider must settle after effects');
      active = providerFrame; active.cursor = 0; active.dirty = false;
      const node = provider.FavoritesProvider({}); assert.ok(node.props.value); value = node.props.value;
      while (active.effects.length) active.effects.shift()!();
    } while (providerFrame.dirty);
    return value;
  };
  const renderCard = (index: number) => { active = cardFrames[index]; active.cursor = 0; return card.default({ recipe, onPress: () => { opens++; } }); };
  const nodes = (node: Element): Element[] => {
    const children = [node.props.children].flat(Infinity);
    // SAFETY: the JSX factory gives each rendered element a props field.
    const elements = children.filter(child => child && Object.hasOwn(Object(child), 'props')) as Element[];
    return [node, ...elements.flatMap(child => nodes(child))];
  };
  const favorite = (index: number) => { const control = nodes(renderCard(index)).find(node => node.props.accessibilityState?.selected !== undefined); assert.ok(control); return control; };
  const detailFavorite = () => {
    const context = vm.createContext({
      exports: {}, recipe, slug: recipe.slug, favoriteSaving: detailSaving, favoriteWrite, screenMounted: { current: true },
      isFavorite: value.isFavorite, isFavoriteSaving: value.isFavoriteSaving, toggleFavorite: value.toggleFavorite,
      setFavoriteSaving: (saving: boolean) => { detailSaving = saving; },
      formatTimeText: () => '', displayCookTime: () => '', ActionButton: 'ActionButton', t: (key: string) => key,
      Alert: { alert: (_title: string, message: string) => detailAlerts.push(message) },
      require: (name: string) => { assert.equal(name, 'react/jsx-runtime'); return { jsx, jsxs: jsx }; },
    });
    vm.runInContext(detailProgram, context);
    // SAFETY: the extracted source assigns the real detail JSX control above.
    return context.detailControl as Element;
  };
  render();
  return { reads, writes, render, favorite, nodes, renderCard, detailFavorite, detailAlerts,
    value: () => value,
    ready: async () => { await drain(); render(); },
    opens: () => opens,
    switchAccount: (id: string, serverUrl = auth.serverUrl) => { auth = { serverUrl, user: { id } }; render(); },
    unmount: () => {
      for (const state of providerFrame.slots) {
        // SAFETY: only effect slots expose cleanup; optional access skips other hooks.
        const effect = state as EffectSlot | undefined; effect?.cleanup?.();
      }
      providerFrame.mounted = false;
    },
    writesAfterUnmount: () => providerFrame.writesAfterUnmount,
  };
}

test('opening detail during a card favorite write shares busy state and ignores another press without a false error', async () => {
  const h = harness(); h.reads[0].resolve(new Set()); await h.ready();
  h.favorite(0).props.onPress!();
  const detail = h.detailFavorite();
  assert.equal(detail.props.loading, true, 'The shared guard is readable synchronously before the provider renders');
  detail.props.onPress!(); await h.ready();
  assert.equal(h.writes.length, 1); assert.equal(h.detailAlerts.length, 0);
  h.writes[0].resolve(); await h.ready();
  assert.equal(h.detailFavorite().props.loading, false); assert.equal(h.detailAlerts.length, 0);
  h.detailFavorite().props.onPress!(); assert.equal(h.writes.length, 2);
  h.writes[1].reject(new Error('Synthetic real write failure')); await h.ready();
  assert.deepEqual(h.detailAlerts, ['recipeHeader.favoriteFailed'], 'A genuine detail failure still shows its notice');
  assert.equal(h.detailFavorite().props.loading, false);
});

test('two card instances share one per-recipe write and both expose saving without blocking recipe navigation', async () => {
  const h = harness(); h.reads[0].resolve(new Set()); await h.ready();
  const first = h.favorite(0); const second = h.favorite(1);
  first.props.onPress!(); second.props.onPress!();
  assert.equal(h.writes.length, 1, 'Two rapid presses before a render dispatch once');
  h.render();
  for (const index of [0, 1]) {
    assert.equal(h.favorite(index).props.disabled, true);
    assert.equal(h.favorite(index).props.accessibilityState?.busy, true);
    assert.ok(h.nodes(h.favorite(index)).some(node => node.type === 'ActivityIndicator'));
  }
  const open = h.nodes(h.renderCard(0)).find(node => node.type === 'PressTapTarget');
  assert.ok(open?.props.onPress); open.props.onPress(); assert.equal(h.opens(), 1);
  h.writes[0].resolve(); await h.ready();
  assert.equal(h.value().isFavorite(recipe.id), true); assert.equal(h.favorite(0).props.disabled, false);
});

test('different recipes can save concurrently, failed writes roll back only their recipe and can be retried', async () => {
  const h = harness(); h.reads[0].resolve(new Set([recipe.id, 'unrelated'])); await h.ready();
  const remove = h.value().toggleFavorite(recipe.id, recipe.slug);
  const other = h.value().toggleFavorite('other', 'other'); h.render();
  assert.deepEqual(h.writes.map(write => write.operation), ['remove', 'add']);
  h.writes[0].reject(new Error('Synthetic favorite failure')); assert.equal(await remove, false); h.render();
  assert.equal(h.value().isFavorite(recipe.id), true); assert.equal(h.value().isFavorite('other'), true);
  assert.equal(h.value().isFavoriteSaving(recipe.id), false); assert.equal(h.value().isFavoriteSaving('other'), true);
  h.writes[1].resolve(); assert.equal(await other, true);
  const retry = h.value().toggleFavorite(recipe.id, recipe.slug); h.writes[2].resolve(); assert.equal(await retry, true); h.render();
  assert.deepEqual(Array.from(h.value().favoriteIds).sort(), ['other', 'unrelated']);
});

test('refresh merges unrelated server favorites without reverting optimistic or recently completed writes', async () => {
  const h = harness(); const add = h.value().toggleFavorite(recipe.id, recipe.slug); h.render();
  h.reads[0].resolve(new Set(['server-other'])); await h.ready();
  assert.equal(h.value().isFavorite(recipe.id), true); assert.equal(h.value().isFavorite('server-other'), true);
  h.writes[0].resolve(); await add; h.render();
  const remove = h.value().toggleFavorite(recipe.id, recipe.slug); const refresh = h.value().refresh();
  h.writes[1].resolve(); await remove; h.reads[1].resolve(new Set([recipe.id, 'server-other', 'server-new'])); await refresh; h.render();
  assert.equal(h.value().isFavorite(recipe.id), false); assert.equal(h.value().isFavorite('server-new'), true);
});

test('account/server changes reject stale reads, rollbacks, locks and callbacks even when returning to the same account', async () => {
  const h = harness(); const oldToggle = h.value().toggleFavorite;
  const oldWrite = oldToggle(recipe.id, recipe.slug);
  h.switchAccount('second-user'); h.switchAccount('first-user');
  const currentWrite = h.value().toggleFavorite(recipe.id, recipe.slug); h.render();
  assert.equal(h.writes.length, 2);
  assert.equal(await oldToggle('stale-recipe', 'stale-recipe'), false);
  h.writes[0].reject(new Error('Obsolete account write failure')); await oldWrite;
  h.reads[0].resolve(new Set(['obsolete-first-user'])); h.reads[1].resolve(new Set(['obsolete-second-user'])); await h.ready();
  assert.equal(h.value().isFavoriteSaving(recipe.id), true); assert.equal(h.value().isFavorite('obsolete-first-user'), false);
  h.reads[2].resolve(new Set(['current-other'])); h.writes[1].resolve(); await currentWrite; await h.ready();
  assert.equal(h.value().isFavorite(recipe.id), true); assert.equal(h.value().isFavorite('current-other'), true);
  h.switchAccount('first-user', 'https://second-synthetic-server.example');
  assert.equal(h.value().favoriteIds.size, 0); assert.equal(h.value().isFavoriteSaving(recipe.id), false);
});

test('unmount ignores pending reads/writes and stale callbacks cannot dispatch again', async () => {
  const h = harness(); const callback = h.value().toggleFavorite; const pending = callback(recipe.id, recipe.slug); h.unmount();
  h.reads[0].resolve(new Set(['too-late'])); h.writes[0].reject(new Error('Late synthetic failure')); await pending; await drain();
  assert.equal(await callback('stale-recipe', 'stale-recipe'), false);
  assert.equal(h.writes.length, 1); assert.equal(h.writesAfterUnmount(), 0);
});
