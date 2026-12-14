import DelayedSpinner from './DelayedSpinner';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import SafeKeyboardAvoidingView from './SafeKeyboardAvoidingView';
import Modal from './AppModal';
import ScreenHeading from './ScreenHeading';
import SearchField from './SearchField';
import ActionButton from './ActionButton';
import CloseButton from './CloseButton';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type ThemeColors, useThemedStyles, useTheme, groupedRow, modalSurface, layout, typography } from '../theme';

interface PickableItem {
  id?: string;
  name: string;
}

interface Props<T extends PickableItem> {
  visible: boolean;
  title: string;
  initialQuery: string;
  search: (query: string) => Promise<T[]>;
  create: (name: string) => Promise<T>;
  onSelect: (item: T, wasCreated: boolean) => void;
  onClose: () => void;
}

// Reused for both Foods and Units in the ingredient-parse review flow --
// lets you either pick an existing one (search-as-you-type, matching
// Mealie's own autocomplete during ingredient review) or create a brand
// new one on the spot when the parser found a term with no match at all.
export default function FoodOrUnitPicker<T extends PickableItem>({
  visible, title, initialQuery, search, create, onSelect, onClose,
}: Props<T>) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [failedCreateName, setFailedCreateName] = useState<string | null>(null);
  const [searchAttempt, setSearchAttempt] = useState(0);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const createPending = useRef(false);

  useEffect(() => {
    if (visible) { setQuery(initialQuery); setFailedCreateName(null); }
  }, [visible, initialQuery]);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    if (searchTimer.current) clearTimeout(searchTimer.current);
    setLoading(true);
    setSearchError(false);
    searchTimer.current = setTimeout(async () => {
      try {
        const matches = await search(query);
        if (active) setResults(matches);
      } catch {
        if (active) setSearchError(true);
      } finally {
        if (active) setLoading(false);
      }
    }, 300);
    return () => { active = false; if (searchTimer.current) clearTimeout(searchTimer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, query, searchAttempt]);

  const updateQuery = (value: string) => { setQuery(value); setFailedCreateName(null); };

  const exactMatch = results.some(r => r.name.toLowerCase() === query.trim().toLowerCase());

  const handleCreate = async () => {
    const trimmed = query.trim();
    if (!trimmed || createPending.current) return;
    createPending.current = true;
    setCreating(true);
    try {
      const created = await create(trimmed);
      setFailedCreateName(null);
      onSelect(created, true);
    } catch {
      setFailedCreateName(trimmed);
    } finally {
      createPending.current = false;
      setCreating(false);
    }
  };

  return (
    <Modal visible={visible} transparent page statusBarTranslucent onRequestClose={onClose}>
      <SafeKeyboardAvoidingView behavior="padding" bottomInset={insets.bottom + 12} style={[styles.overlay, { paddingTop: insets.top + 12,
        paddingLeft: Math.max(layout.screenInset, insets.left + 12), paddingRight: Math.max(layout.screenInset, insets.right + 12) }]}>
        <View style={styles.window}>
          <ScreenHeading variant="modal" title={title}
            actions={<CloseButton label={t('common.cancel')} onPress={onClose} />} />
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
            <SearchField accessibilityLabel={t('common.searchOrTypeNew')}
              value={query}
              onChangeText={updateQuery}
              placeholder={t('common.searchOrTypeNew')}
              onClear={() => updateQuery('')}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
            />

            {!exactMatch && query.trim().length > 0 && (
              failedCreateName === query.trim() ? <View style={styles.errorRegion}>
                <Text accessibilityRole="header" style={styles.errorTitle}>{t('common.createOption', { name: query.trim() })}</Text>
                <Text accessibilityRole="alert" style={styles.errorText}>{t('common.actionFailed')}</Text>
                <ActionButton icon="refresh" label={t('common.retry')}
                  accessibilityLabel={`${t('common.createOption', { name: query.trim() })}: ${t('common.retry')}`}
                  onPress={handleCreate} loading={creating} />
              </View> : <ActionButton label={t('common.createOption', { name: query.trim() })} onPress={handleCreate} loading={creating} />
            )}

            {loading ? (
              <DelayedSpinner color={colors.primary} />
            ) : searchError ? (
              <View style={styles.errorRegion}>
                <Text accessibilityRole="alert" style={styles.errorText}>{t('common.searchUnavailable')}</Text>
                <ActionButton icon="refresh" label={t('common.retry')}
                  accessibilityLabel={`${t('common.searchOrTypeNew')}: ${t('common.retry')}`}
                  onPress={() => setSearchAttempt(attempt => attempt + 1)} />
              </View>
            ) : (
              <View style={styles.resultsList}>
                {results.map(item => (
                  <ActionButton key={item.id ?? item.name} appearance="row" label={item.name}
                    style={styles.resultItem} onPress={() => onSelect(item, false)} />
                ))}
                {!loading && results.length === 0 && (
                  <Text style={styles.emptyText}>{t('common.noMatchesCreateNew')}</Text>
                )}
              </View>
            )}
          </ScrollView>
        </View>
      </SafeKeyboardAvoidingView>
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  overlay: { flex: 1, paddingHorizontal: layout.screenInset, backgroundColor: 'rgba(0,0,0,0.4)' },
  window: { ...modalSurface(colors), flex: 1, width: '100%', maxWidth: 520, alignSelf: 'center', padding: layout.cardPadding },
  body: { gap: 16, paddingBottom: 8 },
  errorRegion: { gap: 12 },
  errorTitle: { fontSize: typography.size.md, fontWeight: typography.weight.semibold, color: colors.textPrimary },
  errorText: { color: colors.error, fontSize: typography.size.md, lineHeight: 23 },
  resultsList: { gap: 4 },
  resultItem: { ...groupedRow(colors), borderBottomWidth: 1 },
  emptyText: { color: colors.textSecondary, textAlign: 'center', fontSize: typography.size.md, marginVertical: 24 },
});
