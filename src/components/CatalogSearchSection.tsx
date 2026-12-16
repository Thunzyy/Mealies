import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { normalizeToolName } from '../../shared/catalogue-contract/contract';
import { normalizePhotoName, type PhotoKind } from '../../shared/catalogue-contract/photoCatalogue';
import { layout, typography, useTheme, useThemedStyles, type ThemeColors } from '../theme';
import AppIcon from './AppIcon';
import CataloguePhoto from './CataloguePhoto';
import SearchField from './SearchField';
import { Card, CardRow } from './controls/Card';
import { Tick } from './controls/Checkmark';
import { HighlightedText } from './controls/HighlightedText';
import { PillButton } from './controls/PillButton';
import { SectionLabel } from './controls/SectionLabel';

/** `value` is what the filter stores (a food ID, a tool slug); `photoId` the Mealie ID owning a personal photo. */
export interface CatalogOption { value: string; name: string; photoId?: string }

/** Rows shown before a search, then added by More; a search shows its first page at once. */
const BROWSE = 6;
const PAGE = 20;

/**
 * Ingredients or utensils as in the shopping list's add sheet: the chosen ones first as rows with
 * their photo and a filled tick (a tap removes one), then a search field over the other rows, the
 * typed term highlighted. `folded` starts closed behind its heading (utensils) unless something is
 * chosen; the heading shows the count and opens it.
 */
export function CatalogSearchSection({ label, kind, options, selected, folded = false, onToggle }: {
  label: string;
  kind: PhotoKind;
  options: CatalogOption[];
  selected: string[];
  folded?: boolean;
  onToggle: (value: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(BROWSE);
  const [open, setOpen] = useState(!folded || selected.length > 0);
  const normalize = kind === 'tool' ? normalizeToolName : normalizePhotoName;
  const alphabetic = useMemo(() => {
    const collator = new Intl.Collator(i18n.language, { sensitivity: 'base', numeric: true });
    return options.map(option => ({ ...option, lookup: normalize(option.name) })).sort((a, b) => collator.compare(a.name, b.name));
  }, [options, i18n.language, normalize]);
  const term = normalize(search);
  // Names starting with the term first, then the shortest: « riz » before « farine de riz ».
  const matches = useMemo(() => (term ? alphabetic.filter(option => option.lookup.includes(term)).sort((a, b) =>
    Number(b.lookup.startsWith(term)) - Number(a.lookup.startsWith(term)) || a.lookup.length - b.lookup.length) : alphabetic)
    .filter(option => !selected.includes(option.value)), [alphabetic, term, selected]);
  const chosen = alphabetic.filter(option => selected.includes(option.value));
  const placeholder = t(kind === 'food' ? 'suggestions.ingredientsSearchPlaceholder' : 'suggestions.toolsSearchPlaceholder');
  const changeSearch = (value: string) => { setSearch(value); setLimit(value.trim() ? PAGE : BROWSE); };
  if (options.length === 0) return null;
  const row = (option: CatalogOption, index: number, checked: boolean) => <CardRow key={option.value} first={index === 0}
    label={<HighlightedText text={option.name} search={checked ? '' : search} />} labelLines={2} chevron={false}
    media={<CataloguePhoto kind={kind} name={option.name} size={40}
      toolId={kind === 'tool' ? option.photoId : undefined} foodId={kind === 'food' ? option.photoId : undefined} />}
    accessibilityLabel={option.name} accessibilityRole="checkbox" accessibilityState={{ checked }} selected={checked}
    onPress={() => onToggle(option.value)}>
    <Tick selected={checked} />
  </CardRow>;
  const heading = folded
    ? <Pressable style={styles.toggle} onPress={() => setOpen(value => !value)} accessibilityRole="button"
      accessibilityState={{ expanded: open }} accessibilityLabel={chosen.length ? `${label}, ${chosen.length}` : label}>
      <SectionLabel>{label}</SectionLabel>
      <View style={styles.toggleEnd}>
        {chosen.length > 0 ? <Text style={styles.count}>{chosen.length}</Text> : null}
        <AppIcon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textSecondary} />
      </View>
    </Pressable>
    : <View style={styles.heading}><SectionLabel>{label}</SectionLabel></View>;
  return (
    <View style={styles.section}>
      {heading}
      {open ? <>
        {chosen.length > 0 ? <Card>{chosen.map((option, index) => row(option, index, true))}</Card> : null}
        <SearchField accessibilityLabel={placeholder} placeholder={placeholder}
          value={search} onChangeText={changeSearch} onClear={() => changeSearch('')} autoCapitalize="none" autoCorrect={false} />
        {matches.length > 0 ? <Card>{matches.slice(0, limit).map((option, index) => row(option, index, false))}</Card>
          : <Text style={styles.hint}>{t('filterModal.noMatches')}</Text>}
        {matches.length > limit ? <PillButton centred label={t('recipeFooter.more')} onPress={() => setLimit(current => current + PAGE)} /> : null}
      </> : null}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  // As the kit's Section: the heading, then what it heads.
  section: { gap: 8 },
  heading: { minHeight: 26, flexDirection: 'row', alignItems: 'center' },
  toggle: { minHeight: layout.touchTarget, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingRight: 8 },
  toggleEnd: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  count: { color: colors.accentText, fontSize: 13, fontWeight: '700' },
  hint: { fontSize: typography.size.sm, color: colors.textSecondary, paddingHorizontal: 8 },
});
