import { useState } from 'react';
import { Text, View } from 'react-native';
import FormField from '../FormField';
import ActionButton from '../ActionButton';
import { HouseholdToggle } from './HouseholdControls';
import { useThemedStyles } from '../../theme';
import { catalogDraft, hexColor, itemName, standardUnits, validCatalogDraft, type CatalogDraft, type CatalogItem, type CatalogKind } from '../../lib/settings/dataCatalog';
import { dataStyles, DataPicker } from './DataControls';
import { useDataText } from './DataText';
import ToolPhotoField from './ToolPhotoField';
import type { ToolPhotoChange } from '../../lib/catalogue/localToolPhoto';
import { useCatalogue } from '../../context/CatalogueContext';
import { useTranslation } from 'react-i18next';
import { normalizeToolName } from '../../../shared/catalogue-contract/contract';
import { catalogueCoverage, type ToolPhotoDestination } from '../../lib/catalogue/toolPhotoCoverage';

/** An unsaved editor state, kept while the user manages labels and restored afterwards. */
export interface EditorState { draft: CatalogDraft; photo?: ToolPhotoChange }

export default function DataEditor({ kind, row, labels, householdSlug, busy, onSave, initial, onManageLabels }: {
  kind: CatalogKind; row?: CatalogItem; labels: CatalogItem[]; householdSlug?: string; busy: boolean;
  onSave: (draft: CatalogDraft, photo?: ToolPhotoChange, destination?: ToolPhotoDestination) => void;
  initial?: EditorState; onManageLabels?: (state: EditorState) => void;
}) {
  const t = useDataText();
  const styles = useThemedStyles(dataStyles);
  const [draft, setDraft] = useState(() => initial?.draft ?? catalogDraft(row, householdSlug));
  const [photo, setPhoto] = useState<ToolPhotoChange | undefined>(initial?.photo);
  const catalogue = useCatalogue();
  const { i18n, t: translate } = useTranslation();
  const photoKind = kind === 'tools' ? 'tool' : kind === 'foods' ? 'food' : undefined;
  const coverage = photoKind ? catalogueCoverage(photoKind, draft.name, catalogue.entries, catalogue.status) : 'unnamed';
  const photoToSave = photo === null || coverage === 'missing' ? photo : undefined;
  const set = <K extends keyof CatalogDraft>(key: K, value: CatalogDraft[K]) => {
    if (key === 'name' && photoKind && normalizeToolName(String(value)) !== normalizeToolName(draft.name)) setPhoto(undefined);
    setDraft(old => ({ ...old, [key]: value }));
  };
  const field = (key: 'name' | 'description' | 'pluralName' | 'abbreviation' | 'pluralAbbreviation' | 'standardQuantity' | 'aliases' | 'url' | 'color') =>
    <FormField label={key === 'name' && kind === 'actions' ? t.title : t[key]} value={draft[key]} onChangeText={v => set(key, v)}
      isDisabled={busy} multiline={key === 'aliases' || key === 'description'}
      keyboardType={key === 'standardQuantity' ? 'decimal-pad' : key === 'url' ? 'url' : 'default'}
      autoCapitalize={key === 'url' || key === 'color' ? 'none' : 'sentences'} />;
  const toggle = (key: 'useAbbreviation' | 'fraction') => <HouseholdToggle label={t[key]} checked={draft[key]}
    disabled={busy} onChange={() => set(key, !draft[key])} />;
  return <View style={styles.stack}>
    {field('name')}
    {(kind === 'foods' || kind === 'units') && <>{field('pluralName')}{field('description')}{field('aliases')}</>}
    {kind === 'foods' && <DataPicker label={t.label} options={labels.map(item => ({ id: item.id, name: itemName(item) }))}
      value={draft.labelId} optional onChange={v => set('labelId', v)} />}
    {kind === 'foods' && onManageLabels && <ActionButton appearance="plain" icon="settings" label={translate('nativeAdmin.manageLabels')}
      disabled={busy} onPress={() => onManageLabels({ draft, photo })} />}
    {householdSlug && kind === 'foods' && <ActionButton
      label={t.onHand + ' · ' + (draft.onHand ? t.yes : t.no)} accessibilityLabel={t.onHand}
      selected={draft.onHand} disabled={busy} onPress={() => set('onHand', !draft.onHand)} />}
    {photoKind && <ToolPhotoField key={normalizeToolName(draft.name)} kind={photoKind} name={draft.name} coverage={coverage}
      toolId={row?.id} disabled={busy} change={photoToSave} onChange={setPhoto} />}
    {kind === 'units' && <>
      {field('abbreviation')}{field('pluralAbbreviation')}{toggle('useAbbreviation')}{toggle('fraction')}
      <Text style={styles.text}>{t.standardHint}</Text>{field('standardQuantity')}
      <DataPicker label={t.standardUnit} options={standardUnits.map(id => ({ id, name: t[id] }))} value={draft.standardUnit} optional onChange={v => set('standardUnit', v)} />
    </>}
    {kind === 'actions' && <>{field('url')}
      <DataPicker label={t.actionType} options={[{ id: 'link', name: t.link }, { id: 'post', name: t.post }]}
        value={draft.actionType} onChange={v => set('actionType', v)} />
    </>}
    {kind === 'labels' && <>{field('color')}{hexColor(draft.color) && <View style={[styles.colorChip, { backgroundColor: draft.color }]} />}</>}
    <ActionButton primary label={t.save} loading={busy} disabled={coverage === 'loading' || !validCatalogDraft(kind, draft)}
      onPress={() => onSave(draft, photoToSave, catalogue.origin && coverage === 'missing'
        ? { origin: catalogue.origin, language: i18n.language.split('-')[0] } : undefined)} />
  </View>;
}
