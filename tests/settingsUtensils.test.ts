import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { Children, isValidElement, type ReactNode } from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { z } from 'zod';
import { pageSchema, userSchema } from '../src/lib/mealieSchemas';
import * as models from '../src/lib/settings/dataCatalog';
import * as coverage from '../src/lib/catalogue/toolPhotoCoverage';
import * as contract from '../shared/catalogue-contract/contract';
import type * as CatalogApi from '../src/lib/settings/dataCatalogApi';
import type { ShoppingRequestScope } from '../src/lib/mealieApi';
import type { UserProfile } from '../src/types';
import type { ToolPhotoChange } from '../src/lib/catalogue/localToolPhoto';

function loadModule<T>(filename: string, dependencies: ReadonlyMap<string, unknown>): T {
  const source = ts.transpileModule(readFileSync(filename, 'utf8'), {
    fileName: filename, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: false, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, URLSearchParams, Error, AbortController, setTimeout, clearTimeout, require: (name: string) => {
    assert.ok(dependencies.has(name), 'Unexpected import ' + name);
    return dependencies.get(name);
  } });
  // SAFETY: the supplied type describes the exports of the actual transpiled source.
  return exports as T;
}

const scope: ShoppingRequestScope = { serverUrl: 'https://example.invalid', token: 'fixture', isCurrent: () => true };
const toolPath = '/api/organizers/tools';

class FixtureHttpError extends Error {
  constructor(readonly status: number) { super(); }
}
function catalogFixture(canOrganize: boolean, shareFailure?: string, conflict?: { status: number; rows: models.CatalogItem[] }) {
  const user = userSchema.parse({ id: 'actor', username: 'organizer', group: 'group', groupId: 'group-id', groupSlug: 'group',
    household: 'home', householdId: 'home-id', householdSlug: 'home', canOrganize });
  const rows: models.CatalogItem[] = [{ id: 'first', name: 'Mixer' }, { id: 'second', name: 'Mixer' }];
  const writes: string[] = [];
  const photos: { server: string; userId: string; id: string; change: ToolPhotoChange }[] = [];
  const uploads: {name: string; language: string; photoUri: string}[] = [];
  const requests: z.infer<typeof contract.contributionSchema>[] = [];
  const api = loadModule<typeof CatalogApi>('src/lib/settings/dataCatalogApi.ts', new Map(Object.entries({
    '../catalogue/client': {
      async contributeToolPhoto(origin: string, payload: typeof uploads[number]) {
        assert.equal(origin, 'https://catalogue.example'); uploads.push(payload); if (shareFailure) throw new Error(shareFailure);
      },
      async contributeCatalogueItem(origin: string, payload: typeof requests[number]) {
        assert.equal(origin, 'https://catalogue.example');
        requests.push(contract.contributionSchema.parse(payload)); if (shareFailure) throw new Error(shareFailure);
      },
    },
    '../catalogue/localToolPhoto': { saveLocalToolPhoto: async (server: string, userId: string, id: string, change: ToolPhotoChange) => {
      photos.push({ server, userId, id, change });
    } },
    zod: { z }, 'expo-file-system/legacy': {}, '../saveFile': {}, '../mealieSchemas': { pageSchema }, './dataCatalog': models,
    '../../../shared/catalogue-contract/contract': contract,
    '../../hooks/useRecipeFilterOptions': { clearRecipeFilterOptionsCache() {} },
    '../mealieApi': { api: { getSelf: async () => user }, MealieHttpError: FixtureHttpError },
    './client': {
      settingsRead(schema: z.ZodType, path: string) {
        if (path.startsWith(toolPath + '/')) return schema.parse(rows.find(row => path === toolPath + '/' + row.id));
        assert.equal(path, toolPath + '?perPage=-1');
        return schema.parse({ items: rows, page: 1, per_page: rows.length, total: rows.length, total_pages: 1 });
      },
      settingsWrite(schema: z.ZodType, path: string, method: string, body: { name: string }) {
        assert.equal(path, toolPath); assert.equal(method, 'POST');
        writes.push(method + ' ' + path);
        if (conflict) { rows.push(...conflict.rows); throw new FixtureHttpError(conflict.status); }
        const row = { ...body, id: 'created' }; rows.push(row);
        return schema.parse(row);
      },
      settingsVoid(path: string, method: string, body: models.CatalogItem) {
        assert.equal(method, 'PUT');
        const index = rows.findIndex(row => path === toolPath + '/' + row.id);
        assert.notEqual(index, -1);
        writes.push(method + ' ' + path); rows[index] = {...body};
      },
      settingsDelete(path: string) {
        const index = rows.findIndex(row => toolPath + '/' + row.id === path);
        assert.notEqual(index, -1); writes.push('DELETE ' + path); rows.splice(index, 1);
      },
    },
  })));
  return { api, user, rows, writes, photos, uploads, requests };
}

interface PhotoItem { id: string; name: string }
interface Control {
  children?: ReactNode; footer?: ReactNode; label?: string; disabled?: boolean;
  onPress?: () => void; onClose?: () => void; onChangeText?: (text: string) => void;
  kind?: string; items?: PhotoItem[]; onDelete?: (id: string) => void;
  coverage?: coverage.ToolCoverage; onChange?: (photo: ToolPhotoChange) => void;
  labels?: models.CatalogItem[]; householdSlug?: string; onSave?: (draft: models.CatalogDraft) => void;
  appearance?: string; icon?: string; onPressIn?: () => void; onLongPress?: () => void; accessibilityState?: { checked?: boolean }; accessibilityLabel?: string;
}
type Screen = (props: { kind: 'tools'; user: UserProfile; scope: ShoppingRequestScope; onClose: () => void; openRecipe: () => void }) => ReactNode;
interface Choice { style: 'cancel' | 'destructive'; onPress?: () => void }
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

function harness(canOrganize = true, catalogueStatus: 'ready' | 'loading' | 'unavailable' = 'ready') {
  const fixture = catalogFixture(canOrganize);
  const states: unknown[] = [];
  let cursor = 0;
  let items: PhotoItem[] | undefined;
  let choices: Choice[] = [];
  const proposed: { foods: readonly string[]; tools: readonly string[] }[] = [];
  const react = {
    useCallback<T>(callback: T) { return callback; },
    useMemo<T>(factory: () => T) { return factory(); },
    useRef<T>(initial: T) { return states[cursor++] ??= { current: initial }; },
    useEffect(effect: () => void, deps: readonly unknown[]) {
      const index = cursor++;
      const previous = states[index];
      if (Array.isArray(previous) && deps.every((dep, i) => dep === previous[i])) return;
      states[index] = deps; effect();
    },
    useState<T extends string | models.CatalogDraft>(initial: T | (() => T)) {
      const index = cursor++;
      // eslint-disable-next-line anti-slop/no-runtime-typeof -- React accepts lazy initializers as well as literal state.
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial;
      // SAFETY: the component initializes this hook position with T above.
      const value = states[index] as T;
      return [value, (next: T | ((current: T) => T)) => {
        // eslint-disable-next-line anti-slop/no-runtime-typeof -- Both forms of React's updater are used by the actual editor.
        states[index] = typeof next === 'function' ? next(value) : next;
      }] as const;
    },
  };
  const native = {
    react, 'react/jsx-runtime': jsxRuntime, 'react-native': { View: 'View', Text: 'Text' },
    'react-i18next': { useTranslation: () => ({ t: (key: string) => key, i18n: {language: 'fr'} }) },
    '../../context/CatalogueContext': { useCatalogue: () => ({ status: catalogueStatus, entries: [], origin: 'https://catalogue.example' }) },
    '../../../shared/catalogue-contract/contract': contract, '../../lib/catalogue/toolPhotoCoverage': coverage,
    '../../theme': { useThemedStyles: () => ({}) }, '../../lib/settings/dataCatalog': models,
    './DataText': { useDataText: () => ({ name: 'Name', save: 'Save', edit: 'Edit', onHand: 'On hand', yes: 'Yes', no: 'No', cancel: 'Cancel', remove: 'Remove' }) },
    './ToolPhotoField': {default: 'PhotoField'},
    './DataControls': { DataPager: 'Pager' }, './HouseholdControls': { HouseholdToggle: 'Toggle' }, '../ActionButton': { default: 'Button' }, '../FormField': { default: 'Field' },
  };
  const editor = loadModule<{ default: (props: Control) => ReactNode }>('src/components/settings/DataEditor.tsx', new Map(Object.entries(native)));
  const screenMocks = {
    ...native, '../../lib/settings/dataCatalogApi': fixture.api,
    '../../lib/appAlert': { AppAlert: { alert: (_title: string, _message: undefined, actions: Choice[]) => { choices = actions; } } },
    '../CatalogPhotoPicker': { CatalogPhotoList: 'List' }, '../FormDialog': { default: 'Dialog' },
    './DataCatalog': { default: 'Manage' }, './DataEditor': { default: 'Editor' },
    './useSettingsJob': { default: () => ({ busy: false, run: (action: () => Promise<void>) => action() }) },
    '../../lib/sessionCache': { sessionCacheKey: () => 'catalog', readSessionCache: () => undefined, writeSessionCache() {} },
    '../../lib/catalogue/autoContribute': { useAutoContribute: (foods: readonly string[], tools: readonly string[]) => { proposed.push({ foods, tools }); } },
    './HouseholdControls': { HouseholdLoadState: 'Loading', useHouseholdResource: (_scope: ShoppingRequestScope, load: () => Promise<PhotoItem[]>) => {
      const reload = async () => { items = await load(); };
      if (!items) void reload();
      return { value: items, reload, setValue(change: (current: PhotoItem[] | undefined) => PhotoItem[] | undefined) { items = change(items); } };
    } },
  };
  const screen = loadModule<{ default: Screen }>('src/components/settings/SettingsUtensils.tsx', new Map(Object.entries(screenMocks)));
  const manage = loadModule<{ default: Screen }>('src/components/settings/DataCatalog.tsx', new Map(Object.entries({
    '../../lib/categoryLabel': {}, '../norish/Card': {}, '../norish/Checkmark': {}, '../SearchField': {}, '../AppSheet': { default: 'AppSheet' },
    ...screenMocks, '../AppCard': { default: 'Card' }, '../CataloguePhoto': { default: 'CataloguePhoto' },
    '../AppIcon': { default: 'Icon' }, '../DelayedSpinner': { default: 'Spinner' }, 'react-native': { View: 'View', Text: 'Text', Pressable: 'Pressable', ActivityIndicator: 'Spinner' },
    '../../theme': { useThemedStyles: () => ({}), useTheme: () => ({ colors: {} }) },
  })));
  const photoField = loadModule<{ default: (props: Control) => ReactNode }>('src/components/settings/ToolPhotoField.tsx', new Map(Object.entries({
    ...native, 'react-native': { Text: 'Text', View: 'View', Image: 'Image', StyleSheet: {} },
    '../../hooks/usePhotoPicker': { usePhotoPicker: () => async () => null },
    '../../context/AuthContext': { useAuth: () => ({ serverUrl: scope.serverUrl, user: fixture.user }) },
    '../../lib/catalogue/localToolPhoto': { useLocalToolPhoto: () => undefined },
    '../AppCard': { default: 'Card' }, '../CataloguePhoto': { default: 'CataloguePhoto' },
  })));
  function controls() {
    cursor = 0;
    const screenProps = { kind: 'tools' as const, user: fixture.user, scope, onClose() {}, openRecipe() {} };
    const tree = screen.default(screenProps);
    const found: { type: string; props: Control }[] = [];
    function visit(nodes: ReactNode) {
      Children.forEach(nodes, node => {
        if (!isValidElement<Control>(node)) return;
        const type = String(node.type);
        found.push({ type, props: node.props });
        if (type === 'Editor') visit(editor.default(node.props));
        else if (type === 'Manage') visit(manage.default(screenProps));
        else if (type === 'PhotoField') visit(photoField.default(node.props));
        else { visit(node.props.children); visit(node.props.footer); }
      });
    }
    visit(tree);
    if (!found.some(node => node.type === 'Editor')) states.length = cursor;
    return found;
  }
  function get(type: string, label?: string) {
    const match = controls().find(node => node.type === type && (!label || node.props.label === label));
    assert.ok(match, 'Missing control ' + [type, label].join(' '));
    return match.props;
  }
  return { ...fixture, controls, get, proposed, get choices() { return choices; } };
}

test('adding a utensil permits cancellation and only persists the explicitly submitted draft', async () => {
  const h = harness();
  h.controls(); await settle();
  h.get('Button', 'nativeAdmin.addTool').onPress!();
  h.get('Field', 'Name').onChangeText!('Discarded');
  h.get('Dialog').onClose!();
  assert.deepEqual(h.writes, []);
  assert.deepEqual(h.requests, []);
  assert.deepEqual(h.uploads, []);
  h.get('Button', 'nativeAdmin.addTool').onPress!();
  assert.equal(h.get('Button', 'Save').disabled, true);
  h.get('Field', 'Name').onChangeText!('Rolling pin');
  assert.ok(h.controls().every(node => !node.props.label?.includes('On hand')));
  assert.equal(h.get('Button', 'Save').disabled, false);
  h.get('Button', 'Save').onPress!(); await settle();
  assert.deepEqual(h.writes, ['POST ' + toolPath]);
  assert.deepEqual(h.rows.at(-1), { id: 'created', name: 'Rolling pin' });
  assert.equal(h.get('List').items?.find(row => row.id === 'created')?.name, 'Rolling pin');
  // The listed utensils, including the new one, are offered to the automatic CMS proposal.
  assert.equal(JSON.stringify(h.proposed.at(-1)), JSON.stringify({ foods: [], tools: ['Mixer', 'Mixer', 'Rolling pin'] }));
});

test('a tool photo uses the created server ID; changing it later writes only to the current device', async () => {
  const f = catalogFixture(true);
  const change = { uri: 'file:///picked/test.png', extension: 'png' };
  await f.api.saveCatalog('tools', undefined, { ...models.catalogDraft(), name: 'Rolling pin' }, f.user, scope, change);
  assert.deepEqual(f.photos, [{ server: scope.serverUrl, userId: f.user.id, id: 'created', change }]);
  const existing = f.rows[1];
  await f.api.saveCatalog('tools', existing, models.catalogDraft(existing, f.user.householdSlug), f.user, scope, change);
  assert.equal(f.photos[1].id, existing.id);
  assert.deepEqual(f.writes, ['POST ' + toolPath]);
  assert.deepEqual(Object.keys(f.rows.at(-1)!).sort(), ['id', 'name']);
});

test('entering another spelling reuses the real utensil, spelling, and household data for its photo', async () => {
  const f = catalogFixture(true);
  const existing = { id: 'peeler', name: 'Éplucheur à lame', householdsWithTool: ['home', 'other'] };
  f.rows.push(existing);
  const photo = { uri: 'file:///private/peeler.png', extension: 'png' };
  const result = await f.api.saveCatalog('tools', undefined, { ...models.catalogDraft(), name: '  EPLUCHEUR   A lame ' },
    f.user, scope, photo, { origin: 'https://catalogue.example', language: 'fr' });
  assert.equal(result, 'submitted');
  assert.deepEqual(f.writes, []);
  assert.deepEqual(f.photos.map(p => p.id), ['peeler']);
  assert.deepEqual(f.uploads.map(p => p.name), ['Éplucheur à lame']);
  assert.deepEqual(f.rows.at(-1), existing);
});

test('concurrent saves of new spelling variants produce one Mealie ID', async () => {
  const f = catalogFixture(true);
  const photo = { uri: 'file:///private/peeler.png', extension: 'png' };
  await Promise.all(['Éplucheur', 'eplucheur'].map(name =>
    f.api.saveCatalog('tools', undefined, { ...models.catalogDraft(), name }, f.user, scope, photo)));
  assert.deepEqual(f.writes, ['POST ' + toolPath]);
  assert.deepEqual(f.photos.map(p => p.id), ['created', 'created']);
});

test('a concurrent server creation is recovered from a duplicate response with one read and no repeated POST', async () => {
  const other = { id: 'other-device', name: 'Éplucheur', householdsWithTool: ['other-home'] };
  const change = { uri: 'file:///private/peeler.png', extension: 'png' };
  const draft = { ...models.catalogDraft(), name: 'EPLUCHEUR' };
  for (const status of [400, 409]) {
    const f = catalogFixture(true, undefined, { status, rows: [other] });
    await f.api.saveCatalog('tools', undefined, draft, f.user, scope, change);
    assert.deepEqual(f.writes, ['POST ' + toolPath]);
    assert.deepEqual(f.photos.map(p => p.id), ['other-device']);
    assert.deepEqual(f.rows.at(-1), other);
  }
  for (const conflict of [{ status: 409, rows: [] }, { status: 403, rows: [other] }]) {
    const f = catalogFixture(true, undefined, conflict);
    await assert.rejects(f.api.saveCatalog('tools', undefined, draft, f.user, scope, change), FixtureHttpError);
    assert.deepEqual(f.writes, ['POST ' + toolPath]);
    assert.deepEqual(f.photos, []);
  }
});

test('ambiguous creation and a rename matching a different ID cannot overwrite personal or Mealie data', async () => {
  const f = catalogFixture(true);
  const photo = { uri: 'file:///private/peeler.png', extension: 'png' };
  const save = (name: string, row?: models.CatalogItem) =>
    f.api.saveCatalog('tools', row, { ...models.catalogDraft(row), name }, f.user, scope, photo);
  await assert.rejects(save('  MIXER '), f.api.ToolNameConflictError);
  const peeler = { id: 'peeler', name: 'Éplucheur' };
  f.rows.push(peeler);
  await assert.rejects(save('Eplucheur', f.rows[0]), f.api.ToolNameConflictError);
  assert.deepEqual(f.writes, []);
  assert.deepEqual(f.photos, []);
});

test('editing the spelling of one utensil preserves its ID, links and household availability', async () => {
  const f = catalogFixture(true);
  const original = { id: 'peeler', name: 'eplucheur', householdsWithTool: ['home', 'other'], extras: { code: 'x' } };
  f.rows.push(original);
  await f.api.saveCatalog('tools', original, { ...models.catalogDraft(original, 'home'), name: 'Éplucheur', onHand: false },
    f.user, scope);
  assert.deepEqual(f.writes, ['PUT ' + toolPath + '/peeler']);
  assert.deepEqual(f.rows.at(-1), { ...original, name: 'Éplucheur' });
});

test('saving a missing utensil submits the chosen photo or one name-only request for the final name', async () => {
  const h = harness();
  h.controls(); await settle();
  h.get('Button', 'nativeAdmin.addTool').onPress!();
  assert.equal(h.get('PhotoField').coverage, 'unnamed');
  h.get('Field', 'Name').onChangeText!('Couteau');
  assert.equal(h.get('PhotoField').coverage, 'illustrated');
  h.get('Field', 'Name').onChangeText!('Test utensil');
  assert.equal(h.get('PhotoField').coverage, 'missing');
  assert.ok(h.get('Button', 'nativeAdmin.addToolPhoto'));
  assert.equal(h.controls().some(node => node.props.label === 'toolIndex.request' || node.props.children === 'toolIndex.photoNotice'), false);
  const photo = {uri:'file:///private/test.png', extension:'png'};
  h.get('PhotoField').onChange!(photo);
  assert.equal(h.uploads.length, 0);
  assert.equal(h.requests.length, 0);
  h.get('Field', 'Name').onChangeText!('Another tool');
  h.get('Button', 'Save').onPress!(); await settle();
  assert.equal(h.uploads.length, 0, 'renaming does not attach the previous choice to a different tool');
  h.get('Button', 'nativeAdmin.addTool').onPress!();
  h.get('Field', 'Name').onChangeText!('Test utensil');
  h.get('PhotoField').onChange!(photo);
  h.get('Button', 'Save').onPress!(); await settle();
  assert.deepEqual(JSON.parse(JSON.stringify(h.uploads)), [{name:'Test utensil',language:'fr',photoUri:photo.uri}]);
  assert.deepEqual(h.requests, [{kind:'tool',name:'Another tool',language:'fr',consent:true}]);
});

test('saving a tool already illustrated in the library makes no contribution', async () => {
  const h = harness();
  h.controls(); await settle();
  h.get('Button', 'nativeAdmin.addTool').onPress!();
  h.get('Field', 'Name').onChangeText!('Couteau');
  h.get('Button', 'Save').onPress!(); await settle();
  assert.equal(h.writes.length, 1);
  assert.deepEqual(h.uploads, []);
  assert.deepEqual(h.requests, []);
});

test('Save waits for the first catalogue lookup but allows a Mealie-only save when it is offline', async () => {
  for (const status of ['loading', 'unavailable'] as const) {
    const h = harness(true, status);
    h.controls(); await settle();
    h.get('Button', 'nativeAdmin.addTool').onPress!();
    h.get('Field', 'Name').onChangeText!('Mortier de test');
    assert.equal(h.get('Button', 'Save').disabled, status === 'loading');
    if (status === 'unavailable') {
      h.get('Button', 'Save').onPress!(); await settle();
      assert.equal(h.writes.length, 1);
    }
    assert.deepEqual(h.requests, []);
    assert.deepEqual(h.uploads, []);
  }
});

test('the management editor indexes a missing utensil on Save, even without another edit', async () => {
  const h = harness();
  h.rows[0].name = 'Mortier de test';
  h.controls(); await settle();
  h.get('Button', 'nativeAdmin.manageTools').onPress!();
  h.controls(); await settle();
  h.get('Button', 'Edit · Mortier de test').onPress!();
  assert.equal(h.get('PhotoField').coverage, 'missing');
  assert.deepEqual(h.requests, []);
  h.get('Button', 'Save').onPress!(); await settle();
  assert.deepEqual(h.requests, [{kind:'tool',name:'Mortier de test',language:'fr',consent:true}]);
  assert.deepEqual(h.uploads, []);
  assert.deepEqual(h.writes, []);
});

test('editing a missing utensil with a personal photo shares only its name when the photo is unchanged or removed', async () => {
  const f = catalogFixture(true);
  const existing = f.rows[0];
  const draft = models.catalogDraft(existing, f.user.householdSlug);
  const destination = { origin: 'https://catalogue.example', language: 'en' };
  await f.api.saveCatalog('tools', existing, draft, f.user, scope, {uri:'file:///private/test.png',extension:'png'});
  for (const change of [undefined, null]) {
    assert.equal(await f.api.saveCatalog('tools', existing, draft, f.user, scope, change, destination), 'sent');
  }
  assert.equal(f.requests.length, 2);
  assert.deepEqual(f.uploads, []);
});

test('a Mealie save failure precedes and prevents any community submission', async () => {
  const f = catalogFixture(true);
  const vanished = { id: 'no-longer-on-server', name: 'Mortier' };
  for (const change of [undefined, {uri:'file:///private/test.png',extension:'png'}]) {
    await assert.rejects(f.api.saveCatalog('tools', vanished, models.catalogDraft(vanished), f.user, scope,
      change, {origin:'https://catalogue.example',language:'fr'}));
  }
  assert.deepEqual(f.photos, []);
  assert.deepEqual(f.uploads, []);
  assert.deepEqual(f.requests, []);
});

test('a failed community upload preserves the saved tool and personal copy without repeating the Mealie mutation', async () => {
  const f = catalogFixture(true, 'rate-limit');
  await assert.rejects(f.api.saveCatalog('tools', undefined, {...models.catalogDraft(), name:'Tool'}, f.user, scope,
    {uri:'file:///private/test.png',extension:'png'}, {origin:'https://catalogue.example',language:'en'}), f.api.ToolPhotoShareError);
  assert.equal(f.photos.length, 1); assert.equal(f.uploads.length, 1); assert.deepEqual(f.writes, ['POST ' + toolPath]);
});

test('trash waits for confirmation, preserves homonyms and deletes exactly the chosen id', async () => {
  const h = harness();
  h.controls(); await settle();
  h.get('List').onDelete!('second');
  const cancel = h.choices.find(choice => choice.style === 'cancel'); assert.ok(cancel); cancel.onPress?.();
  assert.deepEqual(h.writes, []); assert.equal(h.get('List').items?.length, 2);
  h.get('List').onDelete!('second');
  const remove = h.choices.find(choice => choice.style === 'destructive'); assert.ok(remove?.onPress);
  remove.onPress(); await settle();
  assert.deepEqual(h.writes, ['DELETE ' + toolPath + '/second']);
  assert.deepEqual(h.rows.map(row => row.id), ['first']);
  assert.equal(h.get('List').items?.[0]?.id, 'first');
  assert.equal(h.get('List').items?.length, 1);
});

test('a reader can browse utensils without creation, management or deletion controls', async () => {
  const h = harness(false);
  h.controls(); await settle();
  const list = h.get('List');
  assert.equal(list.kind, 'tool'); assert.equal(list.items?.length, 2); assert.equal(list.onDelete, undefined);
  assert.equal(h.controls().some(node => node.type === 'Button' || node.type === 'Editor'), false);
  assert.deepEqual(h.writes, []);
});

test('catalog selection starts quietly or by long press, and each card toggles as one checkbox', async () => {
  const h = harness();
  h.controls(); await settle();
  h.get('Button', 'nativeAdmin.manageTools').onPress!(); h.controls(); await settle();
  const selectButton = h.controls().find(node => node.type === 'Button' && node.props.icon === 'list');
  assert.equal(selectButton?.props.appearance, 'plain');
  const cards = () => h.controls().filter(node => node.type === 'Pressable');
  assert.equal(cards().length, 2);
  assert.equal(cards()[0].props.accessibilityState, undefined, 'cards are not checkboxes before selecting');
  // A real long press: touch down, long press, then the release that also reports a press.
  cards()[0].props.onPressIn!(); cards()[0].props.onLongPress!(); cards()[0].props.onPress?.();
  assert.deepEqual(cards().map(card => card.props.accessibilityState?.checked), [true, false]);
  const tap = (index: number) => { cards()[index].props.onPressIn!(); cards()[index].props.onPress!(); };
  tap(1);
  assert.deepEqual(cards().map(card => card.props.accessibilityState?.checked), [true, true]);
  tap(0);
  assert.deepEqual(cards().map(card => card.props.accessibilityState?.checked), [false, true]);
  h.get('Button', 'Cancel').onPress!();
  assert.equal(cards()[0].props.accessibilityState, undefined);
  assert.equal(h.controls().some(node => node.props.label === 'Cancel'), false);
  assert.deepEqual(h.writes, []);
});
