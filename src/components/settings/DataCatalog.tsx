import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { normalizeToolName } from '../../../shared/catalogue-contract/contract';
import { AppAlert } from '../../lib/appAlert';
import type { UserProfile } from '../../types';
import type { ShoppingRequestScope } from '../../lib/mealieApi';
import { catalogFields, itemName, seedLocales, standardUnits, type CatalogColumn, type CatalogItem, type CatalogKind } from '../../lib/settings/dataCatalog';
import { bulkCatalogItems, listCatalog, mergeCatalog, catalogRecipes, saveCatalog, seedCatalog, ToolNameConflictError, ToolPhotoSaveError, ToolPhotoShareError, type ToolSubmission } from '../../lib/settings/dataCatalogApi';
import { useThemedStyles } from '../../theme';
import { categoryLabel, categoryMealIcon } from '../../lib/categoryLabel';
import { Card, CardRow } from '../controls/Card';
import { Tick } from '../controls/Checkmark';
import SearchField from '../SearchField';
import AppIcon from '../AppIcon';
import ActionButton from '../ActionButton';
import AppCard from '../AppCard';
import AppSheet from '../AppSheet';
import FormDialog from '../FormDialog';
import FormField from '../FormField';
import DataEditor, { type EditorState } from './DataEditor';
import CataloguePhoto from '../CataloguePhoto';
import { useAutoContribute } from '../../lib/catalogue/autoContribute';
import { dataStyles, DataPicker } from './DataControls';
import { useDataText, type DataStrings } from './DataText';
import DelayedSpinner from '../DelayedSpinner';
import { readSessionCache, sessionCacheKey, writeSessionCache } from '../../lib/sessionCache';

type Mode = 'list' | 'edit' | 'bulkLabel' | 'merge' | 'seed' | 'recipes';
// Long lists grow by this many rows as the page scrolls, instead of numbered pages.
const STEP = 30;
// Details shown on each card; the plural name stays in the form, not on the cards.
const defaults: CatalogColumn[] = ['abbreviation','pluralAbbreviation','useAbbreviation','fraction','onHand','label','url','actionType','color'];
function columnValue(row: CatalogItem, field: CatalogColumn, lang: string, t: DataStrings, household?: string) {
  if (field === 'onHand') return row.householdsWithIngredientFood?.includes(household ?? '') ? t.yes : t.no;
  if (field === 'label') return row.label?.name ?? '';
  if (field === 'actionType') return row.actionType === 'post' ? t.post : t.link;
  if (field === 'fraction' || field === 'useAbbreviation') return row[field] ? t.yes : t.no;
  if (field === 'createdAt' && row.createdAt) return new Date(row.createdAt).toLocaleDateString(lang);
  if (field === 'standardUnit') { const unit = standardUnits.find(v => v === row.standardUnit); return unit ? t[unit] : row.standardUnit ?? ''; }
  return String(row[field] ?? '');
}

function isOrganizer(kind: CatalogKind): kind is 'categories' | 'tags' {
  return kind === 'categories' || kind === 'tags';
}

type RecipeLink = { id: string; name: string; slug: string };
export default function DataCatalog({ kind, scope, user, onClose, openRecipe }: {
  kind: CatalogKind; scope: ShoppingRequestScope; user: UserProfile; onClose: () => void; openRecipe: (recipe: RecipeLink) => void;
}) {
  const t = useDataText();
  const { i18n, t: translate } = useTranslation();
  const styles = useThemedStyles(dataStyles);
  // The last list read for this kind shows at once when the page reopens; a fresh read follows.
  const cacheKey = sessionCacheKey(scope, `catalog:${kind}`);
  const cached = readSessionCache<{ rows: CatalogItem[]; labels: CatalogItem[] }>(cacheKey);
  const [rows, setRows] = useState<CatalogItem[]>(() => cached?.rows ?? []);
  // Existing foods and utensils without an image are proposed to the CMS while their list is open.
  const missingFoods = useMemo(() => kind === 'foods' ? rows.map(itemName) : [], [kind, rows]);
  const missingTools = useMemo(() => kind === 'tools' ? rows.map(itemName) : [], [kind, rows]);
  useAutoContribute(missingFoods, missingTools);
  const [labels, setLabels] = useState<CatalogItem[]>(() => cached?.labels ?? []);
  const [mode, setMode] = useState<Mode>('list');
  const organizer = isOrganizer(kind);
  const [actionItemId, setActionItemId] = useState<string>();
  const actionItem = organizer && user.canOrganize && actionItemId ? rows.find(row => row.id === actionItemId) : undefined;
  const [edit, setEdit] = useState<CatalogItem>();
  const recipeFilter = useMemo(() => edit ? [edit.id] : [], [edit]);
  const [selected, setSelected] = useState<string[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(STEP);
  const [recipeCount, setRecipeCount] = useState(0);
  const columns = defaults.filter(col => catalogFields[kind].some(field => col === field));
  const [from, setFrom] = useState('');
  const [target, setTarget] = useState('');
  const [locale, setLocale] = useState(() => seedLocales.find(code => code === i18n.language) ??
    ({ en: 'en-US', fr: 'fr-FR', de: 'de-DE' }[i18n.language]) ?? seedLocales.find(code => code.startsWith(i18n.language + '-')) ?? 'en-US');
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(() => cached === undefined);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState<false | 'catalog' | 'photo' | 'share' | 'nameConflict'>(false);
  const [submission, setSubmission] = useState<ToolSubmission>();
  const [busy, setBusy] = useState(false);
  // Managing labels from a food form swaps this window for the labels catalog and back, keeping the draft.
  const [managingLabels, setManagingLabels] = useState(false);
  const [editorState, setEditorState] = useState<EditorState>();
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    let current = true;
    const known = readSessionCache<{ rows: CatalogItem[]; labels: CatalogItem[] }>(cacheKey);
    setLoadFailed(false);
    if (known) { setRows(known.rows); setLabels(known.labels); } else setLoading(true);
    Promise.all([listCatalog(kind, scope), kind === 'foods' ? listCatalog('labels', scope) : Promise.resolve([])])
      .then(([items, options]) => {
        if (!current) return;
        setRows(items); setLabels(options);
        const ids = new Set(items.map(row => row.id));
        setSelected(previous => previous.filter(id => ids.has(id)));
      }).catch(() => { if (current && !known) setLoadFailed(true); }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [kind, scope, revision, cacheKey]);
  // Edits made here are remembered too, so reopening never shows an older list.
  useEffect(() => {
    if (!loading && !loadFailed) writeSessionCache(cacheKey, { rows, labels });
  }, [rows, labels, loading, loadFailed, cacheKey]);
  const current = () => mounted.current && scope.isCurrent();
  function switchMode(next: Mode) { setError(false); setMode(next); setFrom(''); setTarget(''); setEditorState(undefined); setShown(STEP); }
  function manageLabels(state: EditorState) { setEditorState(state); setManagingLabels(true); }
  async function returnFromLabels() {
    try {
      const fresh = await listCatalog('labels', scope);
      if (!current()) return;
      setLabels(fresh);
      // A label deleted meanwhile must not be saved back onto the food.
      setEditorState(state => state && state.draft.labelId && !fresh.some(label => label.id === state.draft.labelId)
        ? { ...state, draft: { ...state.draft, labelId: '' } } : state);
    } catch { /* The form keeps its choice; saving reports a label the server no longer knows. */ }
    if (current()) setManagingLabels(false);
  }
  async function perform(action: () => Promise<void>, mutation = true) {
    if (lock.current || !current() || (mutation && !user.canOrganize)) return;
    lock.current = true; setBusy(true); setError(false); setSubmission(undefined);
    try {
      await action();
      if (current()) { setMode('list'); setSelected([]); setSelecting(false); }
    } catch (failure) {
      if (current()) {
        setError(failure instanceof ToolNameConflictError ? 'nameConflict' : failure instanceof ToolPhotoSaveError ? 'photo' : failure instanceof ToolPhotoShareError ? 'share' : 'catalog');
        // A missing response can follow a committed create, seed, or merge.
        // Return to the refreshed catalog before the user can submit it again.
        if ((mode === 'edit' && !edit) || failure instanceof ToolPhotoShareError || mode === 'merge' || mode === 'seed') setMode('list');
      }
    }
    finally {
      lock.current = false;
      if (current()) { setBusy(false); if (mutation) setRevision(n => n + 1); }
    }
  }
  const selectedSet = new Set(selected);
  const confirmed = (id: string) => { if (current()) setSelected(old => old.filter(x => x !== id)); };
  function confirmDelete(ids: string[]) {
    const names = rows.filter(row => ids.includes(row.id)).slice(0, 8).map(itemName);
    if (ids.length > names.length) names.push('+' + (ids.length - names.length));
    AppAlert.alert(t.remove + ' · ' + ids.length, t.deletePrompt + '\n\n' + names.join('\n'), [
      { text: t.cancel, style: 'cancel' },
      { text: t.remove, style: 'destructive', onPress: () => {
        setActionItemId(undefined);
        return perform(() => bulkCatalogItems(kind, ids, user, scope, confirmed));
      } },
    ]);
  }
  const options = rows.map(row => ({ id: row.id, name: itemName(row) }));
  const searchText = (value: string) => kind === 'tools' ? normalizeToolName(value) : value.toLocaleLowerCase();
  const term = searchText(query.trim());
  const updateQuery = (value: string) => { setQuery(value); setShown(STEP); };
  const organizerName = (row: CatalogItem) => categoryLabel(itemName(row), translate);
  const filtered = rows.filter(row => [itemName(row),organizer ? organizerName(row) : undefined,row.pluralName,row.description,row.abbreviation,row.label?.name,row.url,
    ...(row.aliases ?? []).map(v => v.name)].some(value => value != null && searchText(value).includes(term)))
    .sort((a,b) => itemName(a).localeCompare(itemName(b), i18n.language));
  const listed = mode === 'list' ? filtered.length : mode === 'recipes' ? recipeCount : 0;
  const showMore = () => setShown(count => count >= listed ? count : count + STEP);
  const allFilteredSelected = filtered.length > 0 && filtered.every(row => selectedSet.has(row.id));
  const toggle = (id: string) => setSelected(old => old.includes(id) ? old.filter(x => x !== id) : [...old, id]);
  const stopSelecting = () => { setSelected([]); setSelecting(false); };
  // A long press starts selecting with that item, the usual shortcut for list selection.
  // Its release must not reach the card's new toggle and unselect the item again; the next touch clears the guard.
  const longPressed = useRef(false);
  const startSelecting = (id?: string) => { longPressed.current = !!id; setSelected(id ? [id] : []); setSelecting(true); };
  const pressCard = (id: string) => { if (longPressed.current) longPressed.current = false; else toggle(id); };
  const editItem = (row?: CatalogItem) => { setEdit(row); switchMode('edit'); };
  const showRecipes = (row: CatalogItem) => { setEdit(row); switchMode('recipes'); };
  function openOrganizer(row: CatalogItem) {
    if (user.canOrganize) setActionItemId(row.id);
    else showRecipes(row);
  }
  const hasRecipeLinks = kind === 'foods' || organizer;
  const title = mode === 'list' ? t[kind] : mode === 'edit' ? (edit ? t.edit + ' · ' + itemName(edit) : t.new + ' · ' + t[kind])
    : mode === 'recipes' && edit ? itemName(edit) : t[mode];
  if (managingLabels && kind === 'foods') return <DataCatalog kind="labels" scope={scope} user={user} openRecipe={openRecipe}
    onClose={() => { void returnFromLabels(); }} />;
  // While selecting, the actions on the selection stay pinned at the bottom of the page.
  const selectionBar = mode === 'list' && selecting ? <View style={styles.selectionBar}>
    <View style={styles.spread}>
      <Text style={styles.heading} accessibilityLiveRegion="polite">{t.selected} · {selected.length}</Text>
      <ActionButton appearance="plain" label={allFilteredSelected ? t.clearSelection : t.selectFiltered}
        disabled={!filtered.length}
        onPress={() => setSelected(allFilteredSelected ? [] : [...new Set([...selected, ...filtered.map(row => row.id)])])} />
    </View>
    <View style={styles.selectionActions}>
      {kind === 'foods' && <ActionButton style={styles.selectionAction} label={t.bulkLabel} icon="tag" disabled={!selected.length} onPress={() => switchMode('bulkLabel')} />}
      <ActionButton style={styles.selectionAction} primary tone="danger" label={selected.length ? t.remove + ' · ' + selected.length : t.remove} icon="trash"
        disabled={!selected.length} onPress={() => confirmDelete(selected)} />
    </View>
  </View> : undefined;
  return <FormDialog visible page nativePickers belowSheet={organizer} title={title} busy={busy || !!actionItem} footer={selectionBar}
    onEndReached={mode === 'list' || mode === 'recipes' ? showMore : undefined}
    onClose={() => { if (mode === 'list') onClose(); else switchMode('list'); }}
    onBack={mode === 'list' ? undefined : () => switchMode('list')}>
    {actionItem && <AppSheet visible title={itemName(actionItem)} busy={busy} onClose={() => setActionItemId(undefined)}>
      <Card>
        <CardRow first icon="book" label={t.viewRecipes} chevron={false}
          onPress={() => { setActionItemId(undefined); showRecipes(actionItem); }} />
        <CardRow icon="pencil" label={t.edit} chevron={false}
          onPress={() => { setActionItemId(undefined); editItem(actionItem); }} />
        <CardRow icon="trash" label={t.remove} destructive chevron={false}
          onPress={() => confirmDelete([actionItem.id])} />
      </Card>
    </AppSheet>}
    {submission && mode === 'list' && <Text accessibilityLiveRegion="polite" style={styles.text}>{translate('toolIndex.' + submission)}</Text>}
    {error && <Text accessibilityRole="alert" style={styles.error}>{error === 'photo' ? translate('nativeAdmin.toolPhotoSaveFailed') : error === 'share' ? translate('toolIndex.shareFailed') : error === 'nameConflict' ? translate('toolIndex.nameConflict') : t.error}{selecting ? ' ' + t.partial : ''}</Text>}
    {mode === 'list' && <>
      {organizer
        ? <SearchField accessibilityLabel={t.search} placeholder={t.search} value={query}
            onChangeText={updateQuery} onClear={() => updateQuery('')} />
        : <FormField label={t.search} value={query} onChangeText={updateQuery} />}
      {loading ? <DelayedSpinner /> : loadFailed ? <><Text style={styles.error}>{t.loadError}</Text><ActionButton label={t.retry} onPress={() => setRevision(n => n + 1)} /></> : <>
        <View style={styles.listHeader}>
          <Text style={styles.text}>{filtered.length ? t.total + ' · ' + filtered.length : t.empty}</Text>
          {user.canOrganize && <View style={styles.toolbar}>
            {(selecting || filtered.length > 0) && <ActionButton appearance="plain" label={selecting ? t.cancel : t.select}
              icon={selecting ? 'x' : 'list'} onPress={() => selecting ? stopSelecting() : startSelecting()} />}
            {!selecting && <ActionButton primary label={t.new} onPress={() => editItem()} />}
          </View>}
        </View>
        {selecting && selected.length === 0 && <Text style={styles.text}>{t.selectHint}</Text>}
        {organizer ? (filtered.length > 0 && <Card>
          {filtered.slice(0, shown).map((row, index) => {
            const checked = selectedSet.has(row.id);
            const label = organizerName(row);
            const original = itemName(row);
            return <CardRow key={row.id} first={index === 0} label={label}
              hint={label !== original ? original : undefined} icon={categoryMealIcon(original) ?? (kind === 'tags' ? 'tag' : 'grid')}
              accessibilityRole={selecting ? 'checkbox' : 'button'}
              accessibilityState={selecting ? { checked } : undefined}
              accessibilityHint={selecting ? undefined : user.canOrganize ? t.more : t.viewRecipes}
              chevron={!selecting && !user.canOrganize} disabled={busy}
              onLongPress={!selecting && user.canOrganize ? () => startSelecting(row.id) : undefined}
              onPressIn={() => { longPressed.current = false; }}
              onPress={() => selecting ? pressCard(row.id) : openOrganizer(row)}>
              {selecting ? <Tick selected={checked} /> : user.canOrganize && <AppIcon name="more" size={20} />}
            </CardRow>;
          })}
        </Card>) : filtered.slice(0, shown).map(row => {
          const checked = selectedSet.has(row.id);
          // While selecting, the whole card is one checkbox; otherwise a long press starts selecting it.
          return <Pressable key={row.id} disabled={!selecting && !user.canOrganize}
            onPressIn={() => { longPressed.current = false; }}
            onPress={selecting ? () => pressCard(row.id) : undefined}
            onLongPress={!selecting && user.canOrganize ? () => startSelecting(row.id) : undefined}
            accessible={selecting} accessibilityRole={selecting ? 'checkbox' : undefined}
            accessibilityState={selecting ? { checked } : undefined} accessibilityLabel={selecting ? itemName(row) : undefined}>
          <AppCard variant="inset" style={[styles.stack, selecting && checked && styles.cardChecked]}>
          <View style={styles.cardRow}>
            {selecting && <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
            </View>}
            {(kind === 'tools' || kind === 'foods') && <CataloguePhoto kind={kind === 'tools' ? 'tool' : 'food'} name={itemName(row)} size={40}
              toolId={kind === 'tools' ? row.id : undefined} foodId={kind === 'foods' ? row.id : undefined} />}
            <Text style={styles.cardTitle}>{itemName(row)}</Text>
            {!selecting && <>
              {hasRecipeLinks && <ActionButton compact appearance="plain" label={t.viewRecipes + ' · ' + itemName(row)} icon="book" onPress={() => showRecipes(row)} />}
              {user.canOrganize && <>
                <ActionButton compact appearance="plain" label={t.edit + ' · ' + itemName(row)} icon="pencil" onPress={() => editItem(row)} />
                <ActionButton compact appearance="plain" tone="danger" label={t.remove + ' · ' + itemName(row)} icon="trash" onPress={() => confirmDelete([row.id])} />
              </>}
            </>}
          </View>
          {columns.map(key => {
            const value = columnValue(row, key, i18n.language, t, user.householdSlug);
            return value ? <Text key={key} style={styles.text}>{t[key]} · {value}</Text> : null;
          })}
        </AppCard></Pressable>;
        })}
        {shown < filtered.length && <ActivityIndicator />}
        {user.canOrganize && !selecting && <View style={styles.stack}>
          {(kind === 'foods' || kind === 'units') && <ActionButton label={t.merge} disabled={rows.length < 2} onPress={() => switchMode('merge')} />}
          {(kind === 'foods' || kind === 'units' || kind === 'labels') && <ActionButton label={t.seed} onPress={() => switchMode('seed')} />}
        </View>}
      </>}
    </>}
    {mode === 'edit' && user.canOrganize && <DataEditor kind={kind} row={edit} labels={labels} householdSlug={user.householdSlug} busy={busy}
      initial={editorState} onManageLabels={kind === 'foods' ? manageLabels : undefined}
      onSave={(draft, photo, destination) => perform(async () => {
        const result = await saveCatalog(kind, edit, draft, user, scope, photo, destination);
        if (current()) setSubmission(result);
      })} />}
    {mode === 'seed' && user.canOrganize && (kind === 'foods' || kind === 'units' || kind === 'labels') && <>
      <Text style={styles.text}>{t.seedHint}</Text>
      <DataPicker label={t.seedLocale} value={locale} options={seedLocales.map(id => ({ id, name: localeName(id, i18n.language) }))} onChange={setLocale} />
      <ActionButton primary label={t.seed} loading={busy} onPress={() => perform(() => seedCatalog(kind, locale, user, scope))} />
    </>}
    {mode === 'merge' && user.canOrganize && (kind === 'foods' || kind === 'units') && <>
      <Text style={styles.text}>{t.mergePrompt}</Text>
      <DataPicker label={t.mergeFrom} value={from} options={options} onChange={setFrom} />
      <DataPicker label={t.mergeInto} value={target} options={options.filter(item => item.id !== from)} onChange={setTarget} />
      <ActionButton primary tone="danger" label={t.merge} disabled={!from || !target || from === target} loading={busy}
        onPress={() => AppAlert.alert(t.merge, [t.mergePrompt, options.find(item => item.id === from)?.name + ' → ' + options.find(item => item.id === target)?.name].join('\n\n'), [
          { text: t.cancel, style: 'cancel' }, { text: t.merge, style: 'destructive', onPress: () => perform(() => mergeCatalog(kind, from, target, user, scope)) },
        ])} />
    </>}
    {mode === 'bulkLabel' && user.canOrganize && <>
      <Text style={styles.heading}>{t.selected} · {selected.length}</Text>
      {rows.filter(row => selectedSet.has(row.id)).map(row => <Text key={row.id} style={styles.text}>{itemName(row)}</Text>)}
      <DataPicker label={t.label} options={labels.map(row => ({ id: row.id, name: itemName(row) }))} value={target} onChange={setTarget} />
      <ActionButton label={t.assign} primary disabled={selected.length === 0 || !target} loading={busy}
        onPress={() => perform(() => bulkCatalogItems(kind, selected, user, scope, confirmed, target))} />
    </>}
    {mode === 'recipes' && edit && hasRecipeLinks && <AssociatedRecipes kind={kind} ids={recipeFilter} scope={scope} openRecipe={openRecipe}
      limit={shown} onCount={setRecipeCount} />}
  </FormDialog>;
}

function localeName(id: string, lang: string) {
  try { return new Intl.DisplayNames([lang], { type: 'language' }).of(id) || id; }
  catch { return id; }
}

export function AssociatedRecipes({ kind, ids, scope, openRecipe, limit, onCount }: {
  kind: 'categories' | 'tags' | 'tools' | 'foods'; ids: readonly string[]; scope: ShoppingRequestScope; openRecipe: (recipe: RecipeLink) => void;
  /** Rows shown so far; the page shows more as it scrolls. */
  limit: number; onCount: (count: number) => void;
}) {
  const t = useDataText();
  const styles = useThemedStyles(dataStyles);
  const [items, setItems] = useState<RecipeLink[]>();
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState('');
  useEffect(() => {
    let active = true;
    setError(false);
    catalogRecipes(kind, ids, scope).then(result => { if (active) setItems(result); }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [kind, ids, scope, revision]);
  const filtered = (items ?? []).filter(item => item.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  useEffect(() => { onCount(filtered.length); }, [filtered.length, onCount]);
  if (error) return <><Text style={styles.error}>{t.loadError}</Text><ActionButton label={t.retry} onPress={() => setRevision(n => n+1)} /></>;
  if (!items) return <DelayedSpinner />;
  const organizer = isOrganizer(kind);
  return <>
    {organizer
      ? <SearchField accessibilityLabel={t.search} placeholder={t.search} value={query} onChangeText={setQuery} onClear={() => setQuery('')} />
      : <FormField label={t.search} value={query} onChangeText={setQuery} />}
    <Text style={styles.text}>{t.recipes} · {filtered.length}</Text>
    {organizer ? (filtered.length > 0 && <Card>
      {filtered.slice(0, limit).map((item, index) => <CardRow key={item.id} first={index === 0} label={item.name}
        icon="book" onPress={() => openRecipe(item)} />)}
    </Card>) : filtered.slice(0, limit).map(item => <ActionButton key={item.id} label={item.name} icon="book" appearance="row" onPress={() => openRecipe(item)} />)}
    {limit < filtered.length && <ActivityIndicator />}
  </>;
}
