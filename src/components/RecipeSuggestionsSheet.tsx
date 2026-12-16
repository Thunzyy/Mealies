import DelayedSpinner from './DelayedSpinner';
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/mealieApi';
import { useRecipeFilterOptions } from '../hooks/useRecipeFilterOptions';
import AppSheet from './AppSheet';
import ActionButton from './ActionButton';
import CataloguePhoto from './CataloguePhoto';
import RecipeCard from './RecipeCard';
import { CatalogSearchSection, type CatalogOption } from './CatalogSearchSection';
import { EmptyCard } from './controls/EmptyCard';
import { type ThemeColors, useThemedStyles, useTheme, corners, typography } from '../theme';
import type { RecipeFood, RecipeSuggestion, RecipeTool } from '../types';

/** What a suggested recipe still needs, with the same photos as the catalogue. */
function MissingItems({ foods, tools }: { foods: RecipeFood[]; tools: RecipeTool[] }) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  if (foods.length === 0 && tools.length === 0) {
    return <View style={styles.statusRow}><Text style={styles.haveEverything}>{t('suggestions.haveEverything')}</Text></View>;
  }
  const names = [...foods.map(food => food.name), ...tools.map(tool => tool.name)].join(', ');
  return (
    <View style={styles.missing} accessible accessibilityLabel={t('suggestions.missingLabel', { items: names })}>
      <Text style={styles.missingTitle}>{t('suggestions.missingTitle')}</Text>
      <View style={styles.missingChips}>
        {foods.map(food => <View key={'food:' + (food.id ?? food.name)} style={styles.missingChip}>
          <CataloguePhoto kind="food" name={food.name} foodId={food.id} size={28} />
          <Text style={styles.missingName}>{food.name}</Text>
        </View>)}
        {tools.map(tool => <View key={'tool:' + (tool.id ?? tool.slug)} style={styles.missingChip}>
          <CataloguePhoto kind="tool" name={tool.name} toolId={tool.id} size={28} />
          <Text style={styles.missingName}>{tool.name}</Text>
        </View>)}
      </View>
    </View>
  );
}

/**
 * What can I make, built as the Filters sheet (Norish's): a sheet whose sections are a small heading over
 * a search over photo rows as the shopping add sheet (`CatalogSearchSection`), Clear all as the header's glass item and Find as its confirm. The results are the
 * sheet's second step (Back returns to the choices, which stay chosen); a recipe closes the sheet and opens.
 * Nothing is written to Mealie: Find only reads its suggestions.
 */
export default function RecipeSuggestionsSheet({ visible, onClose, onOpenRecipe }: {
  visible: boolean;
  onClose: () => void;
  onOpenRecipe: (slug: string, name: string) => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { t } = useTranslation();
  const { options, loading, loaded, error, ensureLoaded } = useRecipeFilterOptions();
  const [foods, setFoods] = useState<string[]>([]);
  const [tools, setTools] = useState<string[]>([]);
  const [results, setResults] = useState<RecipeSuggestion[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);

  // The shared session cache: only the first opening waits for Mealie's (large) foods table.
  useEffect(() => { if (visible) void ensureLoaded(); }, [visible, ensureLoaded]);

  // Suggestions are queried by Mealie IDs.
  const foodChoices = useMemo(() => options.foods.flatMap((food): CatalogOption[] => food.id ? [{ value: food.id, name: food.name, photoId: food.id }] : []), [options.foods]);
  const toolChoices = useMemo(() => options.tools.flatMap((tool): CatalogOption[] => tool.id ? [{ value: tool.id, name: tool.name, photoId: tool.id }] : []), [options.tools]);
  const toggle = (setter: React.Dispatch<React.SetStateAction<string[]>>) => (value: string) =>
    setter(previous => previous.includes(value) ? previous.filter(item => item !== value) : [...previous, value]);
  const count = foods.length + tools.length;

  const find = async () => {
    setSearching(true);
    try {
      const data = await api.getRecipeSuggestions({ foods, tools });
      setResults(data.items);
      setSearchError(false);
    } catch {
      setResults(null);
      setSearchError(true);
    } finally {
      setSearching(false);
    }
  };
  const backToChoices = () => { setResults(null); setSearchError(false); };
  const close = () => { backToChoices(); onClose(); };
  const open = (recipe: RecipeSuggestion['recipe']) => { close(); onOpenRecipe(recipe.slug, recipe.name); };
  const showingResults = results !== null || searchError;

  return (
    <AppSheet visible={visible} expand busy={searching} title={t('suggestions.title')} onClose={close}
      onBack={showingResults ? backToChoices : undefined}
      secondary={!showingResults && count > 0 ? [{ label: t('suggestions.clearAll'), icon: 'reset', onPress: () => { setFoods([]); setTools([]); } }] : []}
      confirm={showingResults ? undefined : {
        label: count > 0 ? t('suggestions.findWithCount', { count }) : t('suggestions.find'),
        accessibilityLabel: count > 0 ? t('suggestions.findRecipesWithCount', { count }) : t('suggestions.findRecipes'),
        disabled: count === 0, loading: searching, onPress: find,
      }}>
      {searchError ? <View style={styles.block}>
        <Text accessibilityRole="alert" style={styles.errorText}>{t('common.actionFailed')}</Text>
        <ActionButton icon="refresh" label={t('common.retry')} loading={searching} onPress={() => { void find(); }} />
      </View> : results ? (results.length === 0
        ? <EmptyCard placement="sheet" icon="carrot" title={t('suggestions.emptyResultsTitle')} hint={t('suggestions.emptyResultsSubtitle')} />
        : <View style={styles.results}>
          {results.map(item => <RecipeCard key={item.recipe.id} recipe={item.recipe} variant="expanded" style={styles.resultCard}
            onPress={() => open(item.recipe)} footer={<MissingItems foods={item.missingFoods} tools={item.missingTools} />} />)}
        </View>)
      : loading || (!loaded && !error) ? <View style={styles.centered}><DelayedSpinner color={colors.primary} /></View>
      : error ? <View style={styles.block}>
        <Text accessibilityRole="alert" style={styles.errorText}>{t('filterModal.loadError')}</Text>
        <ActionButton icon="refresh" label={t('common.retry')} onPress={() => { void ensureLoaded(); }} />
      </View>
      : <View style={styles.sections}>
        <CatalogSearchSection label={t('suggestions.ingredientsLabel')} kind="food" options={foodChoices} selected={foods} onToggle={toggle(setFoods)} />
        <CatalogSearchSection label={t('suggestions.toolsLabel')} kind="tool" folded options={toolChoices} selected={tools} onToggle={toggle(setTools)} />
        {foodChoices.length === 0 && toolChoices.length === 0
          ? <EmptyCard placement="sheet" icon="carrot" title={t('filterModal.emptyOptions')} /> : null}
      </View>}
    </AppSheet>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  centered: { minHeight: 96, alignItems: 'center', justifyContent: 'center' },
  block: { gap: 10 },
  errorText: { color: colors.error, fontSize: typography.size.md, lineHeight: 23 },
  // As the Filters sheet: each section is its heading and its chips, the sections apart.
  sections: { gap: 24 },
  results: { gap: 12 },
  resultCard: { marginHorizontal: 0, marginBottom: 0 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingBottom: 12 },
  haveEverything: { flexShrink: 1, fontSize: typography.size.sm, fontWeight: typography.weight.semibold, color: colors.success },
  missing: { gap: 8, paddingHorizontal: 12, paddingBottom: 12 },
  missingTitle: { fontSize: typography.size.sm, fontWeight: typography.weight.semibold, color: colors.textSecondary },
  missingChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  missingChip: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%', paddingLeft: 4, paddingRight: 10, paddingVertical: 4,
    borderRadius: corners.pill, backgroundColor: colors.surfaceElevated },
  missingName: { flexShrink: 1, fontSize: typography.size.sm, color: colors.textPrimary },
});
