import { useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { normalizePhotoName, type PhotoKind } from '../../shared/catalogue-contract/photoCatalogue';
import { normalizeToolName } from '../../shared/catalogue-contract/contract';
import { typography, type ThemeColors, useThemedStyles } from '../theme';
import ActionButton from './ActionButton';
import CataloguePhoto from './CataloguePhoto';
import SearchField from './SearchField';
import { CountRow } from './controls/CountRow';
import { useInSheet } from './sheetContext';

interface CatalogEntry { id: string; name: string; toolId?: string }
interface CatalogItems {
  kind: PhotoKind;
  items: CatalogEntry[];
}
const displayName = (name: string) => name.charAt(0).toLocaleUpperCase() + name.slice(1);

function useCatalogSearch(kind: PhotoKind, items: CatalogEntry[]) {
  const { t, i18n } = useTranslation();
  const [search, setSearch] = useState('');
  const normalize = kind === 'tool' ? normalizeToolName : normalizePhotoName;
  const term = normalize(search);
  const alphabetic = useMemo(() => {
    const collator = new Intl.Collator(i18n.language, { sensitivity: 'base', numeric: true });
    return items.map(item => ({ ...item, lookup: normalize(item.name) }))
      .sort((a, b) => collator.compare(a.name, b.name));
  }, [items, i18n.language, normalize]);
  const matches = useMemo(() => {
    if (!term) return alphabetic;
    return alphabetic.filter(item => item.lookup.includes(term)).sort((a, b) =>
      Number(b.lookup.startsWith(term)) - Number(a.lookup.startsWith(term)) || a.lookup.length - b.lookup.length);
  }, [alphabetic, term]);
  const placeholder = t(kind === 'food' ? 'suggestions.ingredientsSearchPlaceholder' : 'suggestions.toolsSearchPlaceholder');
  return { search, setSearch, matches, placeholder };
}

interface ListProps extends CatalogItems {
  onDelete?: (id: string) => void;
  disabled?: boolean;
}

export function CatalogPhotoList({ kind, items, onDelete, disabled }: ListProps) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const inSheet = useInSheet();
  const list = useRef<FlatList<CatalogEntry>>(null);
  const { search, setSearch, matches, placeholder } = useCatalogSearch(kind, items);
  const changeSearch = (value: string) => {
    setSearch(value);
    list.current?.scrollToOffset({ offset: 0, animated: false });
  };
  return <View style={[styles.picker, styles.fill]}>
    <SearchField accessibilityLabel={placeholder} placeholder={placeholder} value={search}
      onChangeText={changeSearch} onClear={() => changeSearch('')} />
    <FlatList<CatalogEntry> showsVerticalScrollIndicator={false} ref={list} data={matches} keyExtractor={item => item.id}
      style={[styles.countList, inSheet ? styles.sand : styles.surface, styles.fill]} keyboardShouldPersistTaps="handled"
      ListEmptyComponent={<Text style={styles.empty}>{t('filterModal.noMatches')}</Text>}
      // As Norish's counted rows: the picture, the name, and the delete control beside the row.
      renderItem={({ item, index }) => <CountRow first={index === 0} name={displayName(item.name)}
        leading={<CataloguePhoto kind={kind} name={item.name} size={40}
          toolId={kind === 'tool' ? item.id : undefined} foodId={kind === 'food' ? item.id : undefined} />}
        trailing={onDelete && <ActionButton compact appearance="plain" tone="danger" icon="trash" disabled={disabled}
          label={t('nativeAdmin.deleteItem', { name: item.name })} onPress={() => onDelete(item.id)} />} />} />
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  picker: { gap: 10 },
  countList: { borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, overflow: 'hidden' },
  sand: { backgroundColor: colors.sand },
  surface: { backgroundColor: colors.surface },
  fill: { flex: 1, minHeight: 0 },
  empty: { padding: 12, fontSize: typography.size.sm, color: colors.textSecondary },
});
