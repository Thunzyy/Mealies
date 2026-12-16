import DelayedSpinner from './DelayedSpinner';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View, type ScrollViewInstance, type TextInputInstance } from 'react-native';
import AppIcon, { type AppIconName } from './AppIcon';
import { Card, CardRow } from './controls/Card';
import { nextSort, SORT_OPTIONS, type RecipeSort } from '../lib/recipeSort';
import AppSheet from './AppSheet';
import ActionButton from './ActionButton';
import { CatalogSearchSection, type CatalogOption } from './CatalogSearchSection';
import SearchField from './SearchField';
import { EmptyCard } from './controls/EmptyCard';
import { Section } from './controls/Section';
import { Segmented } from './controls/Segmented';
import { StarRating } from './controls/StarRating';
import { ChipRow, ToggleChip } from './controls/ToggleChip';
import { useTranslation } from 'react-i18next';
import { categoryLabel, categoryMealIcon } from '../lib/categoryLabel';
import { type ThemeColors, useThemedStyles, useTheme, typography } from '../theme';
import { activeFilterTotal, EMPTY_FILTERS } from '../hooks/useRecipes';
import type { RecipeFilters } from '../hooks/useRecipes';
import type { FilterOptionSets } from '../hooks/useRecipeFilterOptions';
import { getTimeBuckets } from '../lib/timeEstimate';
import { NUTRITION_FILTERS, type NutritionFilter } from '../lib/recipeNutritionFilter';

type FilterKey = 'tags' | 'categories' | 'tools' | 'foods';
type LimitKey = 'maxTotalMinutes' | 'minRating' | NutritionFilter['key'];

interface Props {
  visible: boolean;
  loading: boolean;
  loaded: boolean;
  error: boolean;
  options: FilterOptionSets;
  filters: RecipeFilters;
  onApply: (filters: RecipeFilters, sort: RecipeSort, favoritesOnly: boolean) => void;
  sort: RecipeSort;
  favoritesOnly: boolean;
  onClose: () => void;
  onRetry: () => void;
}

const NUTRIENT_LABELS = { calories: 'nutrCalories', protein: 'nutrProtein', carbs: 'nutrCarbs', fat: 'nutrFat' } as const;

/**
 * The recipe filters, built as Norish's: every section open, a small heading over its chips, in Norish's
 * order (sort, tag mode, favorites and rating, cooking time, categories, tags), then what Mealie adds
 * (nutrition limits, foods, utensils). Nothing applies until Apply; Clear all clears and applies at once.
 */
export default function RecipeFilterModal({ visible, loading, loaded, error, options, filters, onApply, sort,
  favoritesOnly, onClose, onRetry }: Props) {
  const { colors, theme } = useTheme();
  const scroll = useRef<ScrollViewInstance>(null);
  const input = useRef<TextInputInstance>(null);
  const [editing, setEditing] = useState<NutritionFilter['key']>();
  useEffect(() => { if (!visible) setEditing(undefined); }, [visible]);
  // The keyboard can overlay a native sheet without resizing it. Keep the row and its presets in view.
  const revealAmount = () => {
    const content = scroll.current?.getInnerViewRef();
    if (!content) return;
    input.current?.measureLayout(content, (_x, y) => {
      if (input.current?.isFocused()) scroll.current?.scrollTo({ y: Math.max(0, y - 132), animated: false });
    });
  };
  const styles = useThemedStyles(createStyles);
  const { t } = useTranslation();
  const [draft, setDraft] = useState<RecipeFilters>(filters);
  const [draftSort, setDraftSort] = useState<RecipeSort>(sort);
  const [draftFavorites, setDraftFavorites] = useState(favoritesOnly);

  // Each opening starts from what is applied, so a closed draft never comes back.
  useEffect(() => { if (visible) setDraft(filters); }, [visible, filters]);
  useEffect(() => { if (visible) setDraftSort(sort); }, [visible, sort]);
  useEffect(() => { if (visible) setDraftFavorites(favoritesOnly); }, [visible, favoritesOnly]);

  const toggleDraft = (key: FilterKey, value: string) =>
    setDraft(prev => ({ ...prev, [key]: prev[key].includes(value) ? prev[key].filter(v => v !== value) : [...prev[key], value] }));
  const toggleGroup = (key: FilterKey, value: string, groups: ChipOption[]) =>
    setDraft(prev => {
      const values = groups.find(group => group.value === value)?.values ?? [value];
      const active = values.some(v => prev[key].includes(v));
      return { ...prev, [key]: active ? prev[key].filter(v => !values.includes(v)) : [...prev[key], ...values.filter(v => !prev[key].includes(v))] };
    });
  // One value per limit: tapping the chosen one again clears it.
  const selectLimit = (key: LimitKey, value: number) =>
    setDraft(prev => ({ ...prev, [key]: prev[key] === value ? undefined : value }));
  const chooseSort = (key: RecipeSort['key']) => setDraftSort(prev => nextSort(prev, key));

  const categoryGroups = useMemo(() => groupByLabel(options.categories.map(c => ({ value: c.slug, name: categoryLabel(c.name, t), icon: categoryMealIcon(c.name) }))), [options.categories, t]);
  // A tag carries its meal glyph, or the tag glyph, as everywhere a tag is named.
  const tagChoices = useMemo(() => serverTagChoices(options.tags).map((tag): ChipOption => ({ ...tag, icon: categoryMealIcon(tag.name) ?? 'tag' })), [options.tags]);
  const toolChoices = useMemo(() => options.tools.map((tool): CatalogOption => ({ value: tool.slug, name: tool.name, photoId: tool.id })), [options.tools]);
  const foodChoices = useMemo(() => options.foods.flatMap((food): CatalogOption[] => food.id ? [{ value: food.id, name: food.name, photoId: food.id }] : []), [options.foods]);
  const draftCount = activeFilterTotal(draft) + Number(draftFavorites);

  const applyAndClose = () => {
    onApply(draft, draftSort, draftFavorites);
    onClose();
  };
  const clearAll = () => {
    setDraft(EMPTY_FILTERS);
    onApply(EMPTY_FILTERS, sort, false);
    onClose();
  };

  const hasAnyOptions = options.tags.length > 0 || options.categories.length > 0 || options.tools.length > 0 || options.foods.length > 0;
  const rating = draft.minRating ?? 0;

  return (
    // As Norish's filters: Clear all is the header's secondary item, Apply its prominent confirm.
    <AppSheet visible={visible} expand title={t('recipes.filters')} onClose={onClose} scrollRef={scroll}
      secondary={[{ label: t('common.clearAll'), icon: 'reset', onPress: clearAll }]}
      confirm={{ label: draftCount > 0 ? t('common.applyWithCount', { count: draftCount }) : t('common.apply'), onPress: applyAndClose }}>
      {loading && <View style={styles.centered}><DelayedSpinner color={colors.primary} /></View>}
      {error && <View style={styles.errorBlock}>
        <Text accessibilityRole="alert" style={styles.errorText}>{t('filterModal.loadError')}</Text>
        <ActionButton icon="refresh" label={t('common.retry')} onPress={onRetry} />
      </View>}
      <View style={styles.sections}>
        <Section title={t('filterModal.sort')}>
          <ChipRow>
            {SORT_OPTIONS.map(option => {
              const active = draftSort.key === option.key;
              const label = t(`recipes.sort.${option.key}.label`);
              return <ToggleChip key={option.key} label={label} active={active}
                icon={active ? (draftSort.direction === 'asc' ? 'arrow-up' : 'arrow-down') : undefined}
                accessibilityLabel={active ? `${label}, ${t(`recipes.sort.${option.key}.${draftSort.direction}`)}` : label}
                onPress={() => chooseSort(option.key)} />;
            })}
          </ChipRow>
        </Section>

        {tagChoices.length > 1 ? <Section title={t('filterModal.mode')}>
          <Segmented value={draft.matchAnyTag ? 'any' : 'all'} onChange={value => setDraft(prev => ({ ...prev, matchAnyTag: value === 'any' ? true : undefined }))}
            segments={[
              { value: 'all', label: t('filterModal.modeAll'), accessibilityLabel: t('filterModal.modeAllSpoken') },
              { value: 'any', label: t('filterModal.modeAny'), accessibilityLabel: t('filterModal.modeAnySpoken') },
            ]} />
        </Section> : null}

        <Section title={t('filterModal.favoritesRating')}
          trailing={draft.minRating ? <Text style={styles.trailing}>{t('filterModal.minRatingShort', { count: draft.minRating })}</Text> : null}>
          <View style={styles.inline}>
            <ToggleChip label={t('recipes.favorites')} icon="heart" active={draftFavorites}
              onPress={() => setDraftFavorites(value => !value)} />
            <StarRating value={rating} labelFor={count => t('filterModal.minRatingStars', { count })}
              onChange={count => selectLimit('minRating', count)} />
          </View>
        </Section>

        <Section title={t('filterModal.readyIn')}>
          <ChipRow>
            {getTimeBuckets().map(bucket => <ToggleChip key={bucket.value} label={`≤ ${t(`time.short${bucket.value}`)}`}
              accessibilityLabel={bucket.label} active={draft.maxTotalMinutes === bucket.value}
              onPress={() => selectLimit('maxTotalMinutes', bucket.value)} />)}
          </ChipRow>
        </Section>

        <ChipSection label={t('filterModal.categories')} options={categoryGroups} selected={draft.categories}
          onToggle={value => toggleGroup('categories', value, categoryGroups)} />
        <ChipSection label={t('filterModal.tags')} search options={tagChoices} selected={draft.tags}
          onToggle={value => toggleDraft('tags', value)} />

        {/* Mealie's own per-serving values; a recipe without a value for a filtered nutrient does not match. */}
        <Section title={t('nutritionFilter.title')}>
          <Card>
            {NUTRITION_FILTERS.map((filter, index) => {
              const { key, unit, bound } = filter;
              const value = draft[key];
              const expanded = editing === key;
              const label = t(`recipeDetail.${NUTRIENT_LABELS[filter.label]}`);
              const limit = t(`nutritionFilter.${bound}`);
              const summary = value == null ? `${limit} ${unit}` : `${bound === 'min' ? '≥' : '≤'} ${value} ${unit}`;
              return <View key={key}>
                <CardRow first={index === 0} icon={filter.icon} label={label} chevron={false}
                  accessibilityState={{ expanded }} accessibilityLabel={`${label}, ${limit}, ${value ?? ''} ${unit}`}
                  onPress={() => setEditing(expanded ? undefined : key)}>
                  <Text style={value == null ? styles.bound : styles.limit}>{summary}</Text>
                  <AppIcon name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textSecondary} />
                </CardRow>
                {expanded && <View style={styles.editor}>
                  <ChipRow>
                    {filter.options.map(option => <ToggleChip key={option} solid even label={String(option)}
                      accessibilityLabel={t(`nutritionFilter.${filter.label}`, { value: option })}
                      active={value === option} onPress={() => selectLimit(key, option)} />)}
                  </ChipRow>
                  <View style={styles.field}>
                    <TextInput ref={input} onFocus={revealAmount} style={styles.amount} keyboardAppearance={theme} keyboardType="number-pad"
                      returnKeyType="done" selectTextOnFocus accessibilityLabel={`${label}, ${limit}, ${unit}`}
                      placeholder={t('nutritionFilter.custom')} placeholderTextColor={colors.textSecondary}
                      value={value == null ? '' : String(value)} onChangeText={text => {
                        if (/^\d{0,5}$/.test(text)) setDraft(prev => ({ ...prev, [key]: text ? Number(text) : undefined }));
                      }} />
                    <Text style={styles.bound}>{unit}</Text>
                  </View>
                </View>}
              </View>;
            })}
          </Card>
        </Section>

        <CatalogSearchSection label={t('filterModal.foods')} kind="food" options={foodChoices} selected={draft.foods}
          onToggle={value => toggleDraft('foods', value)} />
        <CatalogSearchSection label={t('filterModal.tools')} kind="tool" folded options={toolChoices} selected={draft.tools}
          onToggle={value => toggleDraft('tools', value)} />

        {loaded && !loading && !error && !hasAnyOptions && (
          <EmptyCard placement="sheet" icon="tags" title={t('filterModal.emptyOptions')} />
        )}
      </View>
    </AppSheet>
  );
}

export interface ChipOption { value: string; name: string; values?: string[]; icon?: AppIconName | undefined }

/**
 * Tags are user-authored server labels: one choice per tag, shown with its real
 * name and never translated or merged. Two tags whose names look alike keep
 * their slug beside the name so they remain distinguishable.
 */
export function serverTagChoices(tags: { name: string; slug: string }[]): ChipOption[] {
  const key = (name: string) => name.trim().toLocaleLowerCase();
  const counts = new Map<string, number>();
  for (const tag of tags) counts.set(key(tag.name), (counts.get(key(tag.name)) ?? 0) + 1);
  return tags.map(tag => ({ value: tag.slug, name: (counts.get(key(tag.name)) ?? 0) > 1 ? `${tag.name} (${tag.slug})` : tag.name }));
}

/** One chip per visible label; identical localized names keep every server value behind them. */
function groupByLabel(options: { value: string; name: string; icon?: AppIconName }[]): ChipOption[] {
  const groups = new Map<string, ChipOption>();
  for (const option of options) {
    // Spelling variants (case, accents, hyphens, spaces) of one label count as the same choice.
    const key = option.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s\-_]+/g, '').toLocaleLowerCase();
    const group = groups.get(key);
    if (group) group.values!.push(option.value);
    else groups.set(key, { value: option.value, name: option.name, values: [option.value], icon: option.icon });
  }
  return [...groups.values()];
}

// Above this many options a section shows the first ones and a search: Mealie can seed thousands of
// foods, and a native view per chip would make the sheet slow to open. The chosen ones always show.
const CHIP_RENDER_CAP = 50;

/** A section of toggle chips, as Norish's Categories and Tags; `search` puts a search field over the chips.
 * Shared with What can I make, built the same way. */
export function ChipSection({ standalone, label, options, selected, search: searchable = false, onToggle }: {
  label: string;
  options: ChipOption[];
  selected: string[];
  search?: boolean;
  standalone?: boolean;
  onToggle: (value: string) => void;
}) {
  const styles = useThemedStyles(createStyles);
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const { shown, matchCount } = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    const matches = term ? options.filter(option => option.name.toLocaleLowerCase().includes(term)) : options;
    const isPicked = (option: ChipOption) => (option.values ?? [option.value]).some(value => selected.includes(value));
    const rest = matches.filter(option => !isPicked(option)).slice(0, CHIP_RENDER_CAP);
    return { shown: [...options.filter(isPicked), ...rest], matchCount: matches.length };
  }, [options, selected, search]);
  if (options.length === 0) return null;
  const content = (
    <>
      {searchable && options.length > 8 ? <SearchField accessibilityLabel={`${label}: ${t('filterModal.searchPlaceholder')}`}
        placeholder={t('filterModal.searchPlaceholder')} value={search} onChangeText={setSearch} onClear={() => setSearch('')}
        autoCapitalize="none" autoCorrect={false} /> : null}
      <ChipRow>
        {shown.map(option => <ToggleChip key={option.value} label={option.name} icon={option.icon}
          active={(option.values ?? [option.value]).some(value => selected.includes(value))} onPress={() => onToggle(option.value)} />)}
        {matchCount === 0 ? <Text style={styles.hint}>{t('filterModal.noMatches')}</Text> : null}
      </ChipRow>
      {matchCount > CHIP_RENDER_CAP ? <Text style={styles.hint}>{t('filterModal.showingOf', { shown: CHIP_RENDER_CAP, total: matchCount })}</Text> : null}
    </>
  );
  return standalone ? <View style={styles.standalone}>{content}</View> : <Section title={label}>{content}</Section>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  standalone: { gap: 12 },
  centered: { minHeight: 96, alignItems: 'center', justifyContent: 'center' },
  errorBlock: { gap: 10, paddingBottom: 16 },
  // Norish's Filters sheet: each section is its heading and its chips, the sections apart.
  sections: { gap: 24 },
  editor: { paddingHorizontal: 14, paddingBottom: 16, gap: 12 },
  bound: { color: colors.textSecondary, fontSize: 15 },
  limit: { color: colors.accentText, fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
  field: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 24, paddingRight: 18 },
  amount: { flex: 1, minHeight: 48, paddingHorizontal: 16, color: colors.textPrimary, fontSize: 16 },
  inline: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  trailing: { color: colors.textSecondary, fontSize: 13, fontWeight: '500' },
  hint: { fontSize: typography.size.sm, color: colors.textSecondary, paddingHorizontal: 8 },
  errorText: { color: colors.error, fontSize: typography.size.md, lineHeight: 23 },
});
